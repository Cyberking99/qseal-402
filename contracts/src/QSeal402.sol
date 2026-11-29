// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IERC20 {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
}

/// @title QSeal402
/// @notice Post-quantum HTTP 402 (x402) stablecoin settlement and ML-DSA-65 receipt anchor on QDay Aevum.
/// @dev Non-custodial: settles tUSD8 directly from payer to provider while enforcing on-chain Confirmation of Payee
///      against the provider's registered keccak256(ML-DSA-65 public key) and anchoring immutable receipt hashes.
contract QSeal402 {
    struct Provider {
        address owner;
        bytes32 mlDsaPubKeyHash;
        string metadataUri;
        uint64 registeredAt;
        uint64 keyVersion;
        bool active;
    }

    struct PaymentRecord {
        address payer;
        address payee;
        uint256 amount;
        bytes32 requestHash;
        bytes32 providerKeyHash;
        uint64 providerKeyVersion;
        uint64 paidAt;
        bytes32 receiptHash;
        bytes32 responseHash;
        bytes32 signatureHash;
        uint64 anchoredAt;
    }

    IERC20 public immutable token;

    uint256 public totalInvoicesPaid;
    uint256 public totalReceiptsAnchored;
    uint256 public totalVolumeSettled;

    mapping(address => Provider) public providers;
    mapping(address => mapping(uint64 => bytes32)) public providerKeyHistory;
    mapping(bytes32 => PaymentRecord) public payments;

    uint256 private _locked = 1;

    error ZeroAddress();
    error ZeroAmount();
    error InvalidInvoiceId();
    error InvalidKeyHash();
    error InvalidReceiptHash();
    error InvalidSignatureHash();
    error ProviderAlreadyActive();
    error ProviderNotActive();
    error SameKeyHash();
    error ProviderKeyMismatch(bytes32 expected, bytes32 actual);
    error InvoiceAlreadyPaid(bytes32 invoiceId);
    error InvoiceExpired(uint64 expiresAt, uint64 currentTime);
    error InvoiceNotFound(bytes32 invoiceId);
    error UnauthorizedPayee(address caller, address expectedPayee);
    error ReceiptAlreadyAnchored(bytes32 invoiceId);
    error TokenTransferFailed();
    error ReentrancyGuardReentrantCall();

    event ProviderRegistered(
        address indexed provider,
        bytes32 indexed mlDsaPubKeyHash,
        uint64 keyVersion,
        string metadataUri
    );
    event ProviderKeyRotated(
        address indexed provider,
        bytes32 indexed previousKeyHash,
        bytes32 indexed newKeyHash,
        uint64 keyVersion
    );
    event ProviderMetadataUpdated(address indexed provider, string metadataUri);
    event ProviderDeactivated(address indexed provider, uint64 keyVersion);

    event InvoicePaid(
        bytes32 indexed invoiceId,
        address indexed payer,
        address indexed payee,
        uint256 amount,
        bytes32 requestHash,
        bytes32 providerKeyHash,
        uint64 providerKeyVersion,
        uint64 paidAt
    );

    event ReceiptAnchored(
        bytes32 indexed invoiceId,
        address indexed payee,
        bytes32 indexed receiptHash,
        bytes32 responseHash,
        bytes32 signatureHash,
        uint64 anchoredAt
    );

    modifier nonReentrant() {
        if (_locked != 1) revert ReentrancyGuardReentrantCall();
        _locked = 2;
        _;
        _locked = 1;
    }

    constructor(address tokenAddress) {
        if (tokenAddress == address(0)) revert ZeroAddress();
        token = IERC20(tokenAddress);
    }

    /// @notice Registers msg.sender as an x402 API provider bound to an ML-DSA-65 public key hash.
    function registerProvider(bytes32 mlDsaPubKeyHash, string calldata metadataUri) external {
        if (mlDsaPubKeyHash == bytes32(0)) revert InvalidKeyHash();

        Provider storage provider = providers[msg.sender];
        if (provider.active) revert ProviderAlreadyActive();

        uint64 nextVersion = provider.keyVersion + 1;
        provider.owner = msg.sender;
        provider.mlDsaPubKeyHash = mlDsaPubKeyHash;
        provider.metadataUri = metadataUri;
        provider.registeredAt = uint64(block.timestamp);
        provider.keyVersion = nextVersion;
        provider.active = true;

        providerKeyHistory[msg.sender][nextVersion] = mlDsaPubKeyHash;

        emit ProviderRegistered(msg.sender, mlDsaPubKeyHash, nextVersion, metadataUri);
    }

    /// @notice Rotates an active provider's ML-DSA-65 public key hash while preserving historical key versions.
    function rotateProviderKey(bytes32 newMlDsaPubKeyHash) external {
        if (newMlDsaPubKeyHash == bytes32(0)) revert InvalidKeyHash();

        Provider storage provider = providers[msg.sender];
        if (!provider.active) revert ProviderNotActive();
        if (provider.mlDsaPubKeyHash == newMlDsaPubKeyHash) revert SameKeyHash();

        bytes32 prevHash = provider.mlDsaPubKeyHash;
        uint64 nextVersion = provider.keyVersion + 1;

        provider.mlDsaPubKeyHash = newMlDsaPubKeyHash;
        provider.keyVersion = nextVersion;
        providerKeyHistory[msg.sender][nextVersion] = newMlDsaPubKeyHash;

        emit ProviderKeyRotated(msg.sender, prevHash, newMlDsaPubKeyHash, nextVersion);
    }

    /// @notice Updates the metadata URI for an active provider.
    function updateProviderMetadata(string calldata metadataUri) external {
        Provider storage provider = providers[msg.sender];
        if (!provider.active) revert ProviderNotActive();

        provider.metadataUri = metadataUri;
        emit ProviderMetadataUpdated(msg.sender, metadataUri);
    }

    /// @notice Deactivates msg.sender as a provider, blocking new invoices to this address.
    function deactivateProvider() external {
        Provider storage provider = providers[msg.sender];
        if (!provider.active) revert ProviderNotActive();

        provider.active = false;
        emit ProviderDeactivated(msg.sender, provider.keyVersion);
    }

    /// @notice Atomically settles a tUSD8 x402 invoice directly to the payee with on-chain Confirmation of Payee.
    function payInvoice(
        bytes32 invoiceId,
        address payee,
        uint256 amount,
        bytes32 requestHash,
        bytes32 expectedProviderKeyHash,
        uint64 expiresAt
    ) external nonReentrant {
        if (invoiceId == bytes32(0)) revert InvalidInvoiceId();
        if (payee == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (expectedProviderKeyHash == bytes32(0)) revert InvalidKeyHash();

        uint64 nowTs = uint64(block.timestamp);
        if (nowTs > expiresAt) revert InvoiceExpired(expiresAt, nowTs);
        if (payments[invoiceId].paidAt != 0) revert InvoiceAlreadyPaid(invoiceId);

        Provider storage provider = providers[payee];
        if (!provider.active) revert ProviderNotActive();
        if (provider.mlDsaPubKeyHash != expectedProviderKeyHash) {
            revert ProviderKeyMismatch(expectedProviderKeyHash, provider.mlDsaPubKeyHash);
        }

        uint64 keyVersion = provider.keyVersion;

        payments[invoiceId] = PaymentRecord({
            payer: msg.sender,
            payee: payee,
            amount: amount,
            requestHash: requestHash,
            providerKeyHash: expectedProviderKeyHash,
            providerKeyVersion: keyVersion,
            paidAt: nowTs,
            receiptHash: bytes32(0),
            responseHash: bytes32(0),
            signatureHash: bytes32(0),
            anchoredAt: 0
        });

        totalInvoicesPaid += 1;
        totalVolumeSettled += amount;

        _safeTransferFrom(token, msg.sender, payee, amount);

        emit InvoicePaid(
            invoiceId,
            msg.sender,
            payee,
            amount,
            requestHash,
            expectedProviderKeyHash,
            keyVersion,
            nowTs
        );
    }

    /// @notice Anchors the ML-DSA-65 signed receipt commitment on-chain after serving the API response.
    function anchorReceipt(
        bytes32 invoiceId,
        bytes32 receiptHash,
        bytes32 responseHash,
        bytes32 signatureHash
    ) external {
        PaymentRecord storage record = payments[invoiceId];
        if (record.paidAt == 0) revert InvoiceNotFound(invoiceId);
        if (msg.sender != record.payee) revert UnauthorizedPayee(msg.sender, record.payee);
        if (record.anchoredAt != 0) revert ReceiptAlreadyAnchored(invoiceId);
        if (receiptHash == bytes32(0)) revert InvalidReceiptHash();
        if (signatureHash == bytes32(0)) revert InvalidSignatureHash();

        uint64 nowTs = uint64(block.timestamp);
        record.receiptHash = receiptHash;
        record.responseHash = responseHash;
        record.signatureHash = signatureHash;
        record.anchoredAt = nowTs;

        totalReceiptsAnchored += 1;

        emit ReceiptAnchored(invoiceId, msg.sender, receiptHash, responseHash, signatureHash, nowTs);
    }

    function getProvider(address providerAddress) external view returns (Provider memory) {
        return providers[providerAddress];
    }

    function getPayment(bytes32 invoiceId) external view returns (PaymentRecord memory) {
        return payments[invoiceId];
    }

    /// @notice Single-call auditor verification for payment settlement, provider key match, and anchored receipt hash.
    function verifyReceiptAnchor(
        bytes32 invoiceId,
        bytes32 expectedReceiptHash,
        bytes32 expectedPubKeyHash
    )
        external
        view
        returns (bool paid, bool keyMatches, bool receiptAnchored, bool receiptMatches)
    {
        PaymentRecord storage record = payments[invoiceId];
        paid = record.paidAt != 0;
        keyMatches = paid && record.providerKeyHash == expectedPubKeyHash;
        receiptAnchored = record.anchoredAt != 0;
        receiptMatches = receiptAnchored && record.receiptHash == expectedReceiptHash;
    }

    function _safeTransferFrom(IERC20 erc20, address from, address to, uint256 amount) internal {
        (bool success, bytes memory data) = address(erc20).call(
            abi.encodeWithSelector(IERC20.transferFrom.selector, from, to, amount)
        );
        if (!success || (data.length != 0 && !abi.decode(data, (bool)))) {
            revert TokenTransferFailed();
        }
    }
}

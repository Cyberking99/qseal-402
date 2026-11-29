// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {QSeal402} from "../src/QSeal402.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {TestBase} from "./TestBase.sol";

contract QSeal402Test is TestBase {
    MockTUSD8 internal tusd8;
    QSeal402 internal qseal;

    address internal provider = address(0x1111);
    address internal agent = address(0x2222);
    address internal attacker = address(0x3333);

    bytes32 internal constant PQ_KEY_HASH_V1 = keccak256("ml-dsa-65-pubkey-v1");
    bytes32 internal constant PQ_KEY_HASH_V2 = keccak256("ml-dsa-65-pubkey-v2");
    bytes32 internal constant REQUEST_HASH = keccak256('{"endpoint":"/api/v1/market-oracle","asset":"QDAY/USD"}');
    bytes32 internal constant RECEIPT_HASH = keccak256("canonical-receipt-json-v1");
    bytes32 internal constant RESPONSE_HASH = keccak256('{"price":"1.42","confidence":"0.99"}');
    bytes32 internal constant SIG_HASH = keccak256("ml-dsa-65-signature-3309-bytes");

    function setUp() public {
        vm.warp(1_764_440_000);
        tusd8 = new MockTUSD8();
        qseal = new QSeal402(address(tusd8));

        tusd8.mint(agent, 1_000_000_000); // 1,000 tUSD8 (6 decimals)

        vm.prank(provider);
        qseal.registerProvider(PQ_KEY_HASH_V1, "https://qseal.local/provider.json");

        vm.prank(agent);
        tusd8.approve(address(qseal), type(uint256).max);
    }

    function test_RegisterProviderAndKeyHistory() public view {
        QSeal402.Provider memory p = qseal.getProvider(provider);
        assertEq(p.owner, provider, "owner mismatch");
        assertEq(p.mlDsaPubKeyHash, PQ_KEY_HASH_V1, "key hash mismatch");
        assertEq(uint256(p.keyVersion), 1, "version mismatch");
        assertTrue(p.active, "provider should be active");
        assertEq(qseal.providerKeyHistory(provider, 1), PQ_KEY_HASH_V1, "history mismatch");
    }

    function test_EndToEndPayAndAnchorReceipt() public {
        bytes32 invoiceId = keccak256("invoice-001");
        uint256 amount = 50_000; // 0.05 tUSD8
        uint64 expiresAt = uint64(block.timestamp + 300);

        uint256 agentBefore = tusd8.balanceOf(agent);
        uint256 providerBefore = tusd8.balanceOf(provider);

        vm.prank(agent);
        qseal.payInvoice(invoiceId, provider, amount, REQUEST_HASH, PQ_KEY_HASH_V1, expiresAt);

        assertEq(tusd8.balanceOf(agent), agentBefore - amount, "agent balance mismatch");
        assertEq(tusd8.balanceOf(provider), providerBefore + amount, "provider balance mismatch");
        assertEq(tusd8.balanceOf(address(qseal)), 0, "contract must stay non-custodial");
        assertEq(qseal.totalInvoicesPaid(), 1, "invoice counter mismatch");
        assertEq(qseal.totalVolumeSettled(), amount, "volume mismatch");

        // Before anchoring: paid & keyMatches true, anchored false
        (bool paid, bool keyMatches, bool anchored, bool receiptMatches) =
            qseal.verifyReceiptAnchor(invoiceId, RECEIPT_HASH, PQ_KEY_HASH_V1);
        assertTrue(paid, "should be paid");
        assertTrue(keyMatches, "key should match");
        assertFalse(anchored, "should not be anchored yet");
        assertFalse(receiptMatches, "receipt should not match yet");

        // Provider anchors ML-DSA-65 receipt commitment
        vm.prank(provider);
        qseal.anchorReceipt(invoiceId, RECEIPT_HASH, RESPONSE_HASH, SIG_HASH);

        assertEq(qseal.totalReceiptsAnchored(), 1, "anchored counter mismatch");

        (paid, keyMatches, anchored, receiptMatches) =
            qseal.verifyReceiptAnchor(invoiceId, RECEIPT_HASH, PQ_KEY_HASH_V1);
        assertTrue(paid, "paid true");
        assertTrue(keyMatches, "keyMatches true");
        assertTrue(anchored, "anchored true");
        assertTrue(receiptMatches, "receiptMatches true");

        // Tampered receipt hash fails check
        (, , , bool tamperedMatch) = qseal.verifyReceiptAnchor(invoiceId, keccak256("tampered"), PQ_KEY_HASH_V1);
        assertFalse(tamperedMatch, "tampered receipt must fail");
    }

    function test_KeyRotationPreservesHistoricalReceiptValidity() public {
        bytes32 invoiceId = keccak256("invoice-rotate");
        vm.prank(agent);
        qseal.payInvoice(invoiceId, provider, 100_000, REQUEST_HASH, PQ_KEY_HASH_V1, uint64(block.timestamp + 300));

        vm.prank(provider);
        qseal.anchorReceipt(invoiceId, RECEIPT_HASH, RESPONSE_HASH, SIG_HASH);

        // Rotate provider ML-DSA-65 key to V2
        vm.prank(provider);
        qseal.rotateProviderKey(PQ_KEY_HASH_V2);

        QSeal402.Provider memory p = qseal.getProvider(provider);
        assertEq(p.mlDsaPubKeyHash, PQ_KEY_HASH_V2, "rotated key mismatch");
        assertEq(uint256(p.keyVersion), 2, "key version mismatch");
        assertEq(qseal.providerKeyHistory(provider, 1), PQ_KEY_HASH_V1, "v1 history lost");
        assertEq(qseal.providerKeyHistory(provider, 2), PQ_KEY_HASH_V2, "v2 history missing");

        // Historical receipt signed under V1 still verifies cleanly
        (bool paid, bool keyMatches, bool anchored, bool receiptMatches) =
            qseal.verifyReceiptAnchor(invoiceId, RECEIPT_HASH, PQ_KEY_HASH_V1);
        assertTrue(paid && keyMatches && anchored && receiptMatches, "historical v1 receipt broke after rotation");

        // New payment expecting stale V1 key reverts (Confirmation of Payee protection)
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(QSeal402.ProviderKeyMismatch.selector, PQ_KEY_HASH_V1, PQ_KEY_HASH_V2));
        qseal.payInvoice(
            keccak256("invoice-stale-key"),
            provider,
            100_000,
            REQUEST_HASH,
            PQ_KEY_HASH_V1,
            uint64(block.timestamp + 300)
        );
    }

    function test_RevertOnInvoiceReplay() public {
        bytes32 invoiceId = keccak256("invoice-replay");
        uint64 expiresAt = uint64(block.timestamp + 300);

        vm.prank(agent);
        qseal.payInvoice(invoiceId, provider, 50_000, REQUEST_HASH, PQ_KEY_HASH_V1, expiresAt);

        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(QSeal402.InvoiceAlreadyPaid.selector, invoiceId));
        qseal.payInvoice(invoiceId, provider, 50_000, REQUEST_HASH, PQ_KEY_HASH_V1, expiresAt);
    }

    function test_RevertOnExpiredInvoice() public {
        bytes32 invoiceId = keccak256("invoice-expired");
        uint64 expiresAt = uint64(block.timestamp - 1);

        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(QSeal402.InvoiceExpired.selector, expiresAt, uint64(block.timestamp))
        );
        qseal.payInvoice(invoiceId, provider, 50_000, REQUEST_HASH, PQ_KEY_HASH_V1, expiresAt);
    }

    function test_RevertOnUnauthorizedAnchorAndDoubleAnchor() public {
        bytes32 invoiceId = keccak256("invoice-auth");
        vm.prank(agent);
        qseal.payInvoice(invoiceId, provider, 50_000, REQUEST_HASH, PQ_KEY_HASH_V1, uint64(block.timestamp + 300));

        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QSeal402.UnauthorizedPayee.selector, attacker, provider));
        qseal.anchorReceipt(invoiceId, RECEIPT_HASH, RESPONSE_HASH, SIG_HASH);

        vm.prank(provider);
        qseal.anchorReceipt(invoiceId, RECEIPT_HASH, RESPONSE_HASH, SIG_HASH);

        vm.prank(provider);
        vm.expectRevert(abi.encodeWithSelector(QSeal402.ReceiptAlreadyAnchored.selector, invoiceId));
        qseal.anchorReceipt(invoiceId, RECEIPT_HASH, RESPONSE_HASH, SIG_HASH);
    }

    function test_DeactivateBlocksNewPayments() public {
        vm.prank(provider);
        qseal.deactivateProvider();

        vm.prank(agent);
        vm.expectRevert(QSeal402.ProviderNotActive.selector);
        qseal.payInvoice(
            keccak256("invoice-deactivated"),
            provider,
            50_000,
            REQUEST_HASH,
            PQ_KEY_HASH_V1,
            uint64(block.timestamp + 300)
        );
    }

    function testFuzz_PayAndAnchor(bytes32 invoiceId, uint96 amount) public {
        vm.assume(invoiceId != bytes32(0));
        vm.assume(amount > 0 && amount <= 500_000_000);

        vm.prank(agent);
        qseal.payInvoice(invoiceId, provider, amount, REQUEST_HASH, PQ_KEY_HASH_V1, uint64(block.timestamp + 600));

        bytes32 rHash = keccak256(abi.encodePacked(invoiceId, amount));
        vm.prank(provider);
        qseal.anchorReceipt(invoiceId, rHash, RESPONSE_HASH, SIG_HASH);

        (bool paid, bool keyMatches, bool anchored, bool receiptMatches) =
            qseal.verifyReceiptAnchor(invoiceId, rHash, PQ_KEY_HASH_V1);
        assertTrue(paid && keyMatches && anchored && receiptMatches, "fuzz verification failed");
    }
}

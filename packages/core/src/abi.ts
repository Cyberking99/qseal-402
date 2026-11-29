import { defineChain, type Chain } from "viem";

export const AEVUM_DEFAULTS = {
  chainId: 44005,
  chainName: "QDay Aevum Testnet",
  rpcUrl: "https://rpc-test.qday.info",
  explorerUrl: "https://explorer-test.qday.info",
  faucetUrl: "https://faucet.qday.info/en",
  tusd8Address: "0x456569838f1d43009A91ebA4263147Afd7233483" as `0x${string}`,
  tusd8Decimals: 6,
  nativeSymbol: "tQDAY",
} as const;

export function makeAevumChain(
  rpcUrl: string = AEVUM_DEFAULTS.rpcUrl,
  chainId: number = AEVUM_DEFAULTS.chainId,
): Chain {
  return defineChain({
    id: chainId,
    name: chainId === 44005 ? AEVUM_DEFAULTS.chainName : `QSeal Local Chain (${chainId})`,
    nativeCurrency: {
      name: chainId === 44005 ? "QDay Testnet" : "Ether",
      symbol: chainId === 44005 ? "tQDAY" : "ETH",
      decimals: 18,
    },
    rpcUrls: {
      default: { http: [rpcUrl] },
    },
    blockExplorers:
      chainId === 44005
        ? {
            default: {
              name: "QDay Aevum Blockscout",
              url: AEVUM_DEFAULTS.explorerUrl,
            },
          }
        : undefined,
    testnet: true,
  });
}

export const ERC20_ABI = [
  {
    type: "function",
    name: "name",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "symbol",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export const QSEAL402_ABI = [
  {
    type: "function",
    name: "token",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "totalInvoicesPaid",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "totalReceiptsAnchored",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "totalVolumeSettled",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "registerProvider",
    stateMutability: "nonpayable",
    inputs: [
      { name: "mlDsaPubKeyHash", type: "bytes32" },
      { name: "metadataUri", type: "string" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "rotateProviderKey",
    stateMutability: "nonpayable",
    inputs: [{ name: "newMlDsaPubKeyHash", type: "bytes32" }],
    outputs: [],
  },
  {
    type: "function",
    name: "payInvoice",
    stateMutability: "nonpayable",
    inputs: [
      { name: "invoiceId", type: "bytes32" },
      { name: "payee", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "requestHash", type: "bytes32" },
      { name: "expectedProviderKeyHash", type: "bytes32" },
      { name: "expiresAt", type: "uint64" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "anchorReceipt",
    stateMutability: "nonpayable",
    inputs: [
      { name: "invoiceId", type: "bytes32" },
      { name: "receiptHash", type: "bytes32" },
      { name: "responseHash", type: "bytes32" },
      { name: "signatureHash", type: "bytes32" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "getProvider",
    stateMutability: "view",
    inputs: [{ name: "providerAddress", type: "address" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "owner", type: "address" },
          { name: "mlDsaPubKeyHash", type: "bytes32" },
          { name: "metadataUri", type: "string" },
          { name: "registeredAt", type: "uint64" },
          { name: "keyVersion", type: "uint64" },
          { name: "active", type: "bool" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "getPayment",
    stateMutability: "view",
    inputs: [{ name: "invoiceId", type: "bytes32" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "payer", type: "address" },
          { name: "payee", type: "address" },
          { name: "amount", type: "uint256" },
          { name: "requestHash", type: "bytes32" },
          { name: "providerKeyHash", type: "bytes32" },
          { name: "providerKeyVersion", type: "uint64" },
          { name: "paidAt", type: "uint64" },
          { name: "receiptHash", type: "bytes32" },
          { name: "responseHash", type: "bytes32" },
          { name: "signatureHash", type: "bytes32" },
          { name: "anchoredAt", type: "uint64" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "verifyReceiptAnchor",
    stateMutability: "view",
    inputs: [
      { name: "invoiceId", type: "bytes32" },
      { name: "expectedReceiptHash", type: "bytes32" },
      { name: "expectedPubKeyHash", type: "bytes32" },
    ],
    outputs: [
      { name: "paid", type: "bool" },
      { name: "keyMatches", type: "bool" },
      { name: "receiptAnchored", type: "bool" },
      { name: "receiptMatches", type: "bool" },
    ],
  },
  {
    type: "event",
    name: "InvoicePaid",
    inputs: [
      { indexed: true, name: "invoiceId", type: "bytes32" },
      { indexed: true, name: "payer", type: "address" },
      { indexed: true, name: "payee", type: "address" },
      { indexed: false, name: "amount", type: "uint256" },
      { indexed: false, name: "requestHash", type: "bytes32" },
      { indexed: false, name: "providerKeyHash", type: "bytes32" },
      { indexed: false, name: "providerKeyVersion", type: "uint64" },
      { indexed: false, name: "paidAt", type: "uint64" },
    ],
  },
  {
    type: "event",
    name: "ReceiptAnchored",
    inputs: [
      { indexed: true, name: "invoiceId", type: "bytes32" },
      { indexed: true, name: "payee", type: "address" },
      { indexed: true, name: "receiptHash", type: "bytes32" },
      { indexed: false, name: "responseHash", type: "bytes32" },
      { indexed: false, name: "signatureHash", type: "bytes32" },
      { indexed: false, name: "anchoredAt", type: "uint64" },
    ],
  },
] as const;

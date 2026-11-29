import { keccak256, stringToBytes, type Address, type Hex } from "viem";
import {
  hashMlDsaPubKey,
  ML_DSA_65_ALGORITHM,
  signMlDsa65,
  verifyMlDsa65,
  type MlDsaKeyPair,
} from "./mlDsa.js";

export const QSEAL_PROTOCOL_VERSION = "qseal-402/v1" as const;

export interface QSealQuotePayload {
  version: typeof QSEAL_PROTOCOL_VERSION;
  algorithm: typeof ML_DSA_65_ALGORITHM;
  chainId: number;
  contractAddress: Address;
  tokenAddress: Address;
  tokenSymbol: string;
  tokenDecimals: number;
  invoiceId: Hex;
  endpoint: string;
  requestHash: Hex;
  payee: Address;
  amount: string; // integer base units as decimal string (6 decimals for tUSD8)
  expiresAt: number; // unix timestamp in seconds
  providerKeyVersion: number;
  providerPubKeyHash: Hex;
}

export interface QSealQuote extends QSealQuotePayload {
  providerPubKey: Hex;
  quoteSignature: Hex;
  quoteSignDurationMs: number;
}

export interface QSealReceiptPayload {
  version: typeof QSEAL_PROTOCOL_VERSION;
  algorithm: typeof ML_DSA_65_ALGORITHM;
  chainId: number;
  contractAddress: Address;
  tokenAddress: Address;
  tokenSymbol: string;
  invoiceId: Hex;
  txHash: Hex;
  endpoint: string;
  payer: Address;
  payee: Address;
  amount: string;
  requestHash: Hex;
  responseHash: Hex;
  paidAt: number;
  issuedAt: number;
  providerKeyVersion: number;
  providerPubKeyHash: Hex;
}

export interface QSealReceipt extends QSealReceiptPayload {
  anchorTxHash: Hex | null;
  providerPubKey: Hex;
  receiptHash: Hex;
  signatureHash: Hex;
  receiptSignature: Hex;
  responsePayload: Record<string, unknown>;
}

export interface QuoteVerificationResult {
  valid: boolean;
  pubKeyHashMatches: boolean;
  signatureValid: boolean;
  notExpired: boolean;
  durationMs: number;
  errors: string[];
}

export interface LocalReceiptVerificationResult {
  valid: boolean;
  durationMs: number;
  publicKeyBytes: number;
  signatureBytes: number;
  checks: {
    pubKeyHashMatches: boolean;
    responseHashMatches: boolean;
    receiptHashMatches: boolean;
    signatureHashMatches: boolean;
    mlDsaSignatureValid: boolean;
  };
  computed: {
    pubKeyHash: Hex | null;
    responseHash: Hex;
    receiptHash: Hex;
    signatureHash: Hex | null;
  };
  errors: string[];
}

/**
 * Deterministic JSON serialization with lexicographically sorted object keys.
 * Guarantees byte-identical signing payloads across Node, CLI, and browser environments.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`);
  return `{${entries.join(",")}}`;
}

export function hashCanonicalPayload(value: unknown): Hex {
  return keccak256(stringToBytes(canonicalizeJson(value)));
}

export function extractQuotePayload(quote: QSealQuotePayload): QSealQuotePayload {
  return {
    version: quote.version,
    algorithm: quote.algorithm,
    chainId: quote.chainId,
    contractAddress: quote.contractAddress,
    tokenAddress: quote.tokenAddress,
    tokenSymbol: quote.tokenSymbol,
    tokenDecimals: quote.tokenDecimals,
    invoiceId: quote.invoiceId,
    endpoint: quote.endpoint,
    requestHash: quote.requestHash,
    payee: quote.payee,
    amount: quote.amount,
    expiresAt: quote.expiresAt,
    providerKeyVersion: quote.providerKeyVersion,
    providerPubKeyHash: quote.providerPubKeyHash,
  };
}

export function extractReceiptPayload(receipt: QSealReceiptPayload): QSealReceiptPayload {
  return {
    version: receipt.version,
    algorithm: receipt.algorithm,
    chainId: receipt.chainId,
    contractAddress: receipt.contractAddress,
    tokenAddress: receipt.tokenAddress,
    tokenSymbol: receipt.tokenSymbol,
    invoiceId: receipt.invoiceId,
    txHash: receipt.txHash,
    endpoint: receipt.endpoint,
    payer: receipt.payer,
    payee: receipt.payee,
    amount: receipt.amount,
    requestHash: receipt.requestHash,
    responseHash: receipt.responseHash,
    paidAt: receipt.paidAt,
    issuedAt: receipt.issuedAt,
    providerKeyVersion: receipt.providerKeyVersion,
    providerPubKeyHash: receipt.providerPubKeyHash,
  };
}

export function buildQuoteSigningMessage(payload: QSealQuotePayload): string {
  return `QSEAL402_QUOTE_V1:${canonicalizeJson(extractQuotePayload(payload))}`;
}

export function buildReceiptSigningMessage(payload: QSealReceiptPayload): string {
  return `QSEAL402_RECEIPT_V1:${canonicalizeJson(extractReceiptPayload(payload))}`;
}

export function computeReceiptHash(payload: QSealReceiptPayload): Hex {
  return keccak256(stringToBytes(canonicalizeJson(extractReceiptPayload(payload))));
}

export function createSignedQuote(payload: QSealQuotePayload, keyPair: MlDsaKeyPair): QSealQuote {
  const cleanPayload = extractQuotePayload(payload);
  const message = buildQuoteSigningMessage(cleanPayload);
  const signed = signMlDsa65(message, keyPair.secretKeyHex);

  return {
    ...cleanPayload,
    providerPubKey: keyPair.publicKeyHex,
    quoteSignature: signed.signatureHex,
    quoteSignDurationMs: Number(signed.durationMs.toFixed(2)),
  };
}

export function verifySignedQuote(quote: QSealQuote, nowUnixSec = Math.floor(Date.now() / 1000)): QuoteVerificationResult {
  const errors: string[] = [];

  let pubKeyHashMatches = false;
  try {
    const derived = hashMlDsaPubKey(quote.providerPubKey);
    pubKeyHashMatches = derived.toLowerCase() === quote.providerPubKeyHash.toLowerCase();
    if (!pubKeyHashMatches) {
      errors.push("Provider ML-DSA-65 public key does not match providerPubKeyHash");
    }
  } catch {
    errors.push("Malformed providerPubKey hex");
  }

  const notExpired = quote.expiresAt >= nowUnixSec;
  if (!notExpired) {
    errors.push(`Quote expired at unix ${quote.expiresAt} (current ${nowUnixSec})`);
  }

  const message = buildQuoteSigningMessage(quote);
  const sigCheck = verifyMlDsa65(message, quote.quoteSignature, quote.providerPubKey);
  if (!sigCheck.valid && sigCheck.error) {
    errors.push(sigCheck.error);
  }

  return {
    valid: pubKeyHashMatches && sigCheck.valid && notExpired,
    pubKeyHashMatches,
    signatureValid: sigCheck.valid,
    notExpired,
    durationMs: sigCheck.durationMs,
    errors,
  };
}

export function createSignedReceipt(
  payload: QSealReceiptPayload,
  keyPair: MlDsaKeyPair,
  responsePayload: Record<string, unknown>,
  anchorTxHash: Hex | null = null,
): QSealReceipt {
  const cleanPayload = extractReceiptPayload(payload);
  const receiptHash = computeReceiptHash(cleanPayload);
  const message = buildReceiptSigningMessage(cleanPayload);
  const signed = signMlDsa65(message, keyPair.secretKeyHex);

  return {
    ...cleanPayload,
    anchorTxHash,
    providerPubKey: keyPair.publicKeyHex,
    receiptHash,
    signatureHash: signed.signatureHash,
    receiptSignature: signed.signatureHex,
    responsePayload,
  };
}

export function verifySignedReceiptLocally(receipt: QSealReceipt): LocalReceiptVerificationResult {
  const errors: string[] = [];

  let computedPubKeyHash: Hex | null = null;
  let pubKeyHashMatches = false;
  try {
    computedPubKeyHash = hashMlDsaPubKey(receipt.providerPubKey);
    pubKeyHashMatches = computedPubKeyHash.toLowerCase() === receipt.providerPubKeyHash.toLowerCase();
    if (!pubKeyHashMatches) {
      errors.push("keccak256(providerPubKey) does not match providerPubKeyHash");
    }
  } catch {
    errors.push("Invalid providerPubKey hex");
  }

  const computedResponseHash = hashCanonicalPayload(receipt.responsePayload);
  const responseHashMatches = computedResponseHash.toLowerCase() === receipt.responseHash.toLowerCase();
  if (!responseHashMatches) {
    errors.push("responsePayload hash does not match receipt responseHash (payload tampered)");
  }

  const computedReceiptHash = computeReceiptHash(receipt);
  const receiptHashMatches = computedReceiptHash.toLowerCase() === receipt.receiptHash.toLowerCase();
  if (!receiptHashMatches) {
    errors.push("Computed canonical receiptHash does not match receipt.receiptHash");
  }

  let computedSignatureHash: Hex | null = null;
  let signatureHashMatches = false;
  try {
    computedSignatureHash = keccak256(receipt.receiptSignature);
    signatureHashMatches = computedSignatureHash.toLowerCase() === receipt.signatureHash.toLowerCase();
    if (!signatureHashMatches) {
      errors.push("keccak256(receiptSignature) does not match signatureHash");
    }
  } catch {
    errors.push("Invalid receiptSignature hex");
  }

  const message = buildReceiptSigningMessage(receipt);
  const sigCheck = verifyMlDsa65(message, receipt.receiptSignature, receipt.providerPubKey);
  if (!sigCheck.valid && sigCheck.error) {
    errors.push(sigCheck.error);
  }

  const valid =
    pubKeyHashMatches &&
    responseHashMatches &&
    receiptHashMatches &&
    signatureHashMatches &&
    sigCheck.valid;

  return {
    valid,
    durationMs: sigCheck.durationMs,
    publicKeyBytes: sigCheck.publicKeyBytes,
    signatureBytes: sigCheck.signatureBytes,
    checks: {
      pubKeyHashMatches,
      responseHashMatches,
      receiptHashMatches,
      signatureHashMatches,
      mlDsaSignatureValid: sigCheck.valid,
    },
    computed: {
      pubKeyHash: computedPubKeyHash,
      responseHash: computedResponseHash,
      receiptHash: computedReceiptHash,
      signatureHash: computedSignatureHash,
    },
    errors,
  };
}

export function formatPaymentHeader(invoiceId: Hex, txHash: Hex): string {
  return `${invoiceId}:${txHash}`;
}

export function parsePaymentHeader(headerValue: string | undefined): { invoiceId: Hex; txHash: Hex } | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  const parts = trimmed.split(":");
  if (parts.length !== 2) return null;
  const [invoiceId, txHash] = parts;
  if (!/^0x[0-9a-fA-F]{64}$/.test(invoiceId) || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
    return null;
  }
  return { invoiceId: invoiceId as Hex, txHash: txHash as Hex };
}

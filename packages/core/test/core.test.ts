import assert from "node:assert/strict";
import test from "node:test";
import { keccak256, stringToBytes, type Hex } from "viem";
import {
  AEVUM_DEFAULTS,
  createSignedQuote,
  createSignedReceipt,
  formatTusd8,
  generateMlDsa65KeyPair,
  hashCanonicalPayload,
  ML_DSA_65_ALGORITHM,
  ML_DSA_65_SIZES,
  QSEAL_PROTOCOL_VERSION,
  verifySignedQuote,
  verifySignedReceiptLocally,
} from "../src/index.js";

const DETERMINISTIC_SEED = ("0x" + "42".repeat(32)) as Hex;
const CONTRACT_ADDR = "0x0000000000000000000000000000000000004020" as const;
const PAYEE_ADDR = "0x1111111111111111111111111111111111111111" as const;
const PAYER_ADDR = "0x2222222222222222222222222222222222222222" as const;

test("ML-DSA-65 keygen produces NIST FIPS 204 sizes deterministically", () => {
  const kp1 = generateMlDsa65KeyPair(DETERMINISTIC_SEED);
  const kp2 = generateMlDsa65KeyPair(DETERMINISTIC_SEED);

  assert.equal(kp1.publicKeyHex, kp2.publicKeyHex);
  assert.equal(kp1.pubKeyHash, kp2.pubKeyHash);
  assert.equal((kp1.publicKeyHex.length - 2) / 2, ML_DSA_65_SIZES.publicKeyBytes);
  assert.equal((kp1.secretKeyHex.length - 2) / 2, ML_DSA_65_SIZES.secretKeyBytes);
});

test("Signed HTTP 402 quote verifies cleanly and rejects tampering", () => {
  const kp = generateMlDsa65KeyPair(DETERMINISTIC_SEED);
  const now = Math.floor(Date.now() / 1000);
  const quote = createSignedQuote(
    {
      version: QSEAL_PROTOCOL_VERSION,
      algorithm: ML_DSA_65_ALGORITHM,
      chainId: AEVUM_DEFAULTS.chainId,
      contractAddress: CONTRACT_ADDR,
      tokenAddress: AEVUM_DEFAULTS.tusd8Address,
      tokenSymbol: "tUSD8",
      tokenDecimals: 6,
      invoiceId: keccak256(stringToBytes("inv-quote-1")),
      endpoint: "/api/v1/market-oracle",
      requestHash: hashCanonicalPayload({ pair: "QDAY/USD" }),
      payee: PAYEE_ADDR,
      amount: "50000",
      expiresAt: now + 300,
      providerKeyVersion: 1,
      providerPubKeyHash: kp.pubKeyHash,
    },
    kp,
  );

  const validRes = verifySignedQuote(quote, now);
  assert.equal(validRes.valid, true);
  assert.equal(validRes.signatureValid, true);
  assert.equal(validRes.pubKeyHashMatches, true);

  // Tamper amount by 1 base unit
  const tamperedRes = verifySignedQuote({ ...quote, amount: "50001" }, now);
  assert.equal(tamperedRes.valid, false);
  assert.equal(tamperedRes.signatureValid, false);
});

test("Signed ML-DSA-65 receipt verifies cleanly and catches every tamper vector", () => {
  const kp = generateMlDsa65KeyPair(DETERMINISTIC_SEED);
  const responsePayload = { pair: "QDAY/USD", priceUsd: "1.4285", confidence: 0.994 };
  const responseHash = hashCanonicalPayload(responsePayload);

  const receipt = createSignedReceipt(
    {
      version: QSEAL_PROTOCOL_VERSION,
      algorithm: ML_DSA_65_ALGORITHM,
      chainId: AEVUM_DEFAULTS.chainId,
      contractAddress: CONTRACT_ADDR,
      tokenAddress: AEVUM_DEFAULTS.tusd8Address,
      tokenSymbol: "tUSD8",
      invoiceId: keccak256(stringToBytes("inv-receipt-1")),
      txHash: keccak256(stringToBytes("tx-hash-1")),
      endpoint: "/api/v1/market-oracle",
      payer: PAYER_ADDR,
      payee: PAYEE_ADDR,
      amount: "50000",
      requestHash: hashCanonicalPayload({ pair: "QDAY/USD" }),
      responseHash,
      paidAt: 1764440100,
      issuedAt: 1764440102,
      providerKeyVersion: 1,
      providerPubKeyHash: kp.pubKeyHash,
    },
    kp,
    responsePayload,
    keccak256(stringToBytes("anchor-tx-1")),
  );

  const ok = verifySignedReceiptLocally(receipt);
  assert.equal(ok.valid, true);
  assert.equal(ok.signatureBytes, ML_DSA_65_SIZES.signatureBytes);
  assert.equal(ok.publicKeyBytes, ML_DSA_65_SIZES.publicKeyBytes);

  // Tamper #1: alter price in responsePayload
  const tamperedData = verifySignedReceiptLocally({
    ...receipt,
    responsePayload: { ...responsePayload, priceUsd: "9.9999" },
  });
  assert.equal(tamperedData.valid, false);
  assert.equal(tamperedData.checks.responseHashMatches, false);

  // Tamper #2: alter payment amount
  const tamperedAmount = verifySignedReceiptLocally({
    ...receipt,
    amount: "5000000",
  });
  assert.equal(tamperedAmount.valid, false);
  assert.equal(tamperedAmount.checks.mlDsaSignatureValid, false);
  assert.equal(tamperedAmount.checks.receiptHashMatches, false);
});

test("Number formatting respects crypto display rules", () => {
  assert.equal(formatTusd8("50000", "detailed").display, "0.05 tUSD8");
  assert.equal(formatTusd8("50000", "detailed").raw, "0.05");
  assert.equal(formatTusd8("0", "detailed").display, "0.00 tUSD8");
  assert.equal(formatTusd8("10", "detailed").display, "<0.0001 tUSD8");
  assert.equal(formatTusd8(null, "detailed").display, "--");
});

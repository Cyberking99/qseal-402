import { keccak256, stringToBytes, type Address, type Hex } from "viem";
import {
  AEVUM_DEFAULTS,
  createSignedReceipt,
  generateMlDsa65KeyPair,
  hashCanonicalPayload,
  ML_DSA_65_ALGORITHM,
  QSEAL_PROTOCOL_VERSION,
  type QSealReceipt,
} from "@qseal/core";

const SAMPLE_SEED =
  "0x717365616c3430322d62726f777365722d73616d706c652d6d6c647361363530" as Hex;

/**
 * Generates a real FIPS 204 ML-DSA-65 signed sample receipt directly in the browser
 * so auditors can test cryptographic verification and tamper detection even offline.
 */
export function buildBrowserSampleReceipt(): QSealReceipt {
  const kp = generateMlDsa65KeyPair(SAMPLE_SEED);
  const responsePayload = {
    service: "qseal-market-oracle/v1",
    pair: "QDAY/USD",
    venue: "aevum-spot",
    priceUsd: "1.4285",
    bidUsd: "1.4279",
    askUsd: "1.4291",
    spreadBps: 8,
    volatility24hPct: 4.12,
    aevumBlock: "4452330",
    chainId: AEVUM_DEFAULTS.chainId,
    observedAt: "2026-11-29T19:00:00.000Z",
  };

  return createSignedReceipt(
    {
      version: QSEAL_PROTOCOL_VERSION,
      algorithm: ML_DSA_65_ALGORITHM,
      chainId: AEVUM_DEFAULTS.chainId,
      contractAddress: "0x0000000000000000000000000000000000004020" as Address,
      tokenAddress: AEVUM_DEFAULTS.tusd8Address,
      tokenSymbol: "tUSD8",
      invoiceId: keccak256(stringToBytes("qseal-offline-sample-invoice-001")),
      txHash: keccak256(stringToBytes("qseal-offline-sample-tx-001")),
      endpoint: "/api/v1/market-oracle",
      payer: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as Address,
      payee: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" as Address,
      amount: "50000",
      requestHash: hashCanonicalPayload({
        endpoint: "/api/v1/market-oracle",
        body: { pair: "QDAY/USD", venue: "aevum-spot" },
      }),
      responseHash: hashCanonicalPayload(responsePayload),
      paidAt: 1764442800,
      issuedAt: 1764442802,
      providerKeyVersion: 1,
      providerPubKeyHash: kp.pubKeyHash,
    },
    kp,
    responsePayload,
    null,
  );
}

import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex, hexToBytes, keccak256, stringToBytes, type Hex } from "viem";

export const ML_DSA_65_ALGORITHM = "ML-DSA-65 (FIPS 204)" as const;

export const ML_DSA_65_SIZES = {
  seedBytes: 32,
  publicKeyBytes: 1952,
  secretKeyBytes: 4032,
  signatureBytes: 3309,
} as const;

export interface MlDsaKeyPair {
  algorithm: typeof ML_DSA_65_ALGORITHM;
  seedHex: Hex;
  publicKeyHex: Hex;
  secretKeyHex: Hex;
  pubKeyHash: Hex;
}

export interface MlDsaSignResult {
  signatureHex: Hex;
  signatureHash: Hex;
  signatureBytes: number;
  durationMs: number;
}

export interface MlDsaVerifyResult {
  valid: boolean;
  durationMs: number;
  publicKeyBytes: number;
  signatureBytes: number;
  error?: string;
}

function nowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

export function randomSeed32Hex(): Hex {
  const bytes = new Uint8Array(ML_DSA_65_SIZES.seedBytes);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function hashMlDsaPubKey(publicKeyHex: Hex): Hex {
  return keccak256(publicKeyHex);
}

export function generateMlDsa65KeyPair(seedHex?: Hex): MlDsaKeyPair {
  const resolvedSeedHex = seedHex ?? randomSeed32Hex();
  const seedBytes = hexToBytes(resolvedSeedHex);
  if (seedBytes.length !== ML_DSA_65_SIZES.seedBytes) {
    throw new Error(`ML-DSA-65 seed must be 32 bytes, received ${seedBytes.length} bytes`);
  }

  const { publicKey, secretKey } = ml_dsa65.keygen(seedBytes);
  const publicKeyHex = bytesToHex(publicKey);
  const secretKeyHex = bytesToHex(secretKey);

  return {
    algorithm: ML_DSA_65_ALGORITHM,
    seedHex: resolvedSeedHex,
    publicKeyHex,
    secretKeyHex,
    pubKeyHash: hashMlDsaPubKey(publicKeyHex),
  };
}

export function signMlDsa65(message: string | Uint8Array, secretKeyHex: Hex): MlDsaSignResult {
  const msgBytes = typeof message === "string" ? stringToBytes(message) : message;
  const skBytes = hexToBytes(secretKeyHex);
  if (skBytes.length !== ML_DSA_65_SIZES.secretKeyBytes) {
    throw new Error(`ML-DSA-65 secret key must be ${ML_DSA_65_SIZES.secretKeyBytes} bytes`);
  }

  const start = nowMs();
  const sigBytes = ml_dsa65.sign(msgBytes, skBytes);
  const durationMs = nowMs() - start;

  const signatureHex = bytesToHex(sigBytes);
  return {
    signatureHex,
    signatureHash: keccak256(signatureHex),
    signatureBytes: sigBytes.length,
    durationMs,
  };
}

export function verifyMlDsa65(
  message: string | Uint8Array,
  signatureHex: Hex,
  publicKeyHex: Hex,
): MlDsaVerifyResult {
  const start = nowMs();
  try {
    const msgBytes = typeof message === "string" ? stringToBytes(message) : message;
    const sigBytes = hexToBytes(signatureHex);
    const pkBytes = hexToBytes(publicKeyHex);

    if (pkBytes.length !== ML_DSA_65_SIZES.publicKeyBytes) {
      return {
        valid: false,
        durationMs: nowMs() - start,
        publicKeyBytes: pkBytes.length,
        signatureBytes: sigBytes.length,
        error: `Invalid ML-DSA-65 public key length: ${pkBytes.length} (expected ${ML_DSA_65_SIZES.publicKeyBytes})`,
      };
    }

    if (sigBytes.length !== ML_DSA_65_SIZES.signatureBytes) {
      return {
        valid: false,
        durationMs: nowMs() - start,
        publicKeyBytes: pkBytes.length,
        signatureBytes: sigBytes.length,
        error: `Invalid ML-DSA-65 signature length: ${sigBytes.length} (expected ${ML_DSA_65_SIZES.signatureBytes})`,
      };
    }

    const valid = ml_dsa65.verify(sigBytes, msgBytes, pkBytes);
    return {
      valid,
      durationMs: nowMs() - start,
      publicKeyBytes: pkBytes.length,
      signatureBytes: sigBytes.length,
      ...(valid ? {} : { error: "ML-DSA-65 lattice signature verification failed" }),
    };
  } catch (err) {
    return {
      valid: false,
      durationMs: nowMs() - start,
      publicKeyBytes: 0,
      signatureBytes: 0,
      error: err instanceof Error ? err.message : "Malformed hex or signature input",
    };
  }
}

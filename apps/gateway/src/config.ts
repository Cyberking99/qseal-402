import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { type Address, type Hex } from "viem";
import { AEVUM_DEFAULTS } from "@qseal/core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load project/.env first, then local gateway .env if present
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../.env") });

// Standard deterministic Anvil dev keys (ONLY used when CHAIN_ID === 31337 and env keys are omitted)
const ANVIL_ACCOUNT_0_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as Hex;
const ANVIL_ACCOUNT_1_KEY =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex;
const DEFAULT_LOCAL_PQ_SEED =
  "0x717365616c3430322d716461792d616576756d2d6d6c64736136352d73656564" as Hex;

export interface GatewayConfig {
  port: number;
  rpcUrl: string;
  chainId: number;
  explorerUrl: string;
  tusd8Address: Address;
  contractAddress: Address;
  providerPrivateKey: Hex;
  providerPqSeed: Hex;
  agentPrivateKey: Hex | null;
  gatewayPublicUrl: string;
}

function requireHexEnv(name: string, fallback?: Hex): Hex {
  const val = process.env[name]?.trim();
  if (val && /^0x[0-9a-fA-F]+$/.test(val)) {
    return val as Hex;
  }
  if (fallback) return fallback;
  throw new Error(`Missing or invalid hex environment variable: ${name}`);
}

export function loadGatewayConfig(): GatewayConfig {
  const chainId = Number(process.env.AEVUM_CHAIN_ID || AEVUM_DEFAULTS.chainId);
  const isLocal = chainId === 31337;

  const rpcUrl = process.env.AEVUM_RPC_URL?.trim() || (isLocal ? "http://127.0.0.1:8545" : AEVUM_DEFAULTS.rpcUrl);
  const explorerUrl = process.env.AEVUM_EXPLORER_URL?.trim() || (isLocal ? "" : AEVUM_DEFAULTS.explorerUrl);
  const tusd8Address = (process.env.TUSD8_ADDRESS?.trim() || AEVUM_DEFAULTS.tusd8Address) as Address;
  const contractAddress = process.env.QSEAL_CONTRACT_ADDRESS?.trim() as Address | undefined;

  if (!contractAddress || !/^0x[0-9a-fA-F]{40}$/.test(contractAddress)) {
    throw new Error(
      "QSEAL_CONTRACT_ADDRESS is required in project/.env (deploy QSeal402.sol first and set its address).",
    );
  }

  const providerPrivateKey = requireHexEnv(
    "PROVIDER_PRIVATE_KEY",
    isLocal ? ANVIL_ACCOUNT_0_KEY : undefined,
  );
  const providerPqSeed = requireHexEnv("PROVIDER_PQ_SEED", DEFAULT_LOCAL_PQ_SEED);

  const rawAgentKey = process.env.AGENT_PRIVATE_KEY?.trim();
  const agentPrivateKey =
    rawAgentKey && /^0x[0-9a-fA-F]{64}$/.test(rawAgentKey)
      ? (rawAgentKey as Hex)
      : isLocal
        ? ANVIL_ACCOUNT_1_KEY
        : null;

  const port = Number(process.env.GATEWAY_PORT || 4020);
  const gatewayPublicUrl = process.env.GATEWAY_PUBLIC_URL?.trim() || `http://127.0.0.1:${port}`;

  return {
    port,
    rpcUrl,
    chainId,
    explorerUrl,
    tusd8Address,
    contractAddress,
    providerPrivateKey,
    providerPqSeed,
    agentPrivateKey,
    gatewayPublicUrl,
  };
}

import type { Address, Hex } from "viem";
import type { QSealQuote, QSealReceipt } from "@qseal/core";

export interface PaidEndpointInfo {
  id: string;
  path: string;
  method: "POST";
  name: string;
  tagline: string;
  priceBaseUnits: string;
  priceDisplay: string;
  sampleBody: Record<string, unknown>;
}

export interface GatewayInfo {
  protocol: string;
  algorithm: string;
  mlDsaSizes: {
    seedBytes: number;
    publicKeyBytes: number;
    secretKeyBytes: number;
    signatureBytes: number;
  };
  network: {
    chainId: number;
    name: string;
    rpcUrl: string;
    explorerUrl: string;
    latestBlock: string;
    tusd8Address: Address;
    contractAddress: Address;
  };
  provider: {
    address: Address;
    keyVersion: number;
    pubKeyHash: Hex;
    publicKey: Hex;
    tusd8Balance: string;
    tusd8BalanceFormatted: string;
  };
  demoAgent: {
    enabled: boolean;
    address?: Address;
    tusd8Balance?: string;
    tusd8BalanceFormatted?: string;
  };
  metrics: {
    totalInvoicesPaid: string;
    totalReceiptsAnchored: string;
    totalVolumeSettled: string;
  };
  endpoints: PaidEndpointInfo[];
}

export interface ProtocolStepTrace {
  id: string;
  title: string;
  status: "idle" | "running" | "ok" | "error";
  durationMs?: number;
  summary: string;
  meta?: Record<string, unknown>;
}

export interface RunTraceResult {
  ok: boolean;
  quote?: QSealQuote;
  data?: Record<string, unknown>;
  receipt?: QSealReceipt;
  steps: ProtocolStepTrace[];
  error?: string;
}

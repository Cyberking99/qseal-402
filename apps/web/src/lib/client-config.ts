import { AEVUM_DEFAULTS } from "@qseal/core";

export const CLIENT_CONFIG = {
  gatewayUrl: process.env.NEXT_PUBLIC_GATEWAY_URL || "http://127.0.0.1:4020",
  rpcUrl: process.env.NEXT_PUBLIC_RPC_URL || AEVUM_DEFAULTS.rpcUrl,
  chainId: Number(process.env.NEXT_PUBLIC_CHAIN_ID || AEVUM_DEFAULTS.chainId),
  explorerUrl: process.env.NEXT_PUBLIC_EXPLORER_URL || AEVUM_DEFAULTS.explorerUrl,
  tusd8Address: (process.env.NEXT_PUBLIC_TUSD8_ADDRESS || AEVUM_DEFAULTS.tusd8Address) as `0x${string}`,
  contractAddress: (process.env.NEXT_PUBLIC_QSEAL_CONTRACT_ADDRESS || "") as `0x${string}` | "",
  faucetUrl: AEVUM_DEFAULTS.faucetUrl,
} as const;

export function explorerTxUrl(explorerUrl: string, txHash: string | null | undefined): string | null {
  if (!explorerUrl || !txHash) return null;
  return `${explorerUrl.replace(/\/$/, "")}/tx/${txHash}`;
}

export function explorerAddressUrl(explorerUrl: string, address: string | null | undefined): string | null {
  if (!explorerUrl || !address) return null;
  return `${explorerUrl.replace(/\/$/, "")}/address/${address}`;
}

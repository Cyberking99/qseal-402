"use client";

import { ExternalLink, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import { shortenHex } from "@qseal/core";
import { CLIENT_CONFIG, explorerAddressUrl } from "@/lib/client-config";
import type { GatewayInfo } from "@/lib/types";

interface TopBarProps {
  info: GatewayInfo | null;
  gatewayOnline: boolean;
  loadingInfo: boolean;
  walletAddress: `0x${string}` | null;
  walletError: string | null;
  onConnectWallet: () => void;
  onRefresh: () => void;
}

export function TopBar({
  info,
  gatewayOnline,
  loadingInfo,
  walletAddress,
  walletError,
  onConnectWallet,
  onRefresh,
}: TopBarProps) {
  const chainId = info?.network.chainId ?? CLIENT_CONFIG.chainId;
  const chainName = info?.network.name ?? "QDay Aevum Testnet";
  const explorerUrl = info?.network.explorerUrl ?? CLIENT_CONFIG.explorerUrl;
  const contractHref = explorerAddressUrl(explorerUrl, info?.network.contractAddress);

  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-line-strong bg-elevated text-accent">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold tracking-tight text-ink">QSeal 402</span>
              <span className="rounded border border-line bg-elevated px-1.5 py-0.5 font-mono text-[11px] font-medium text-accent">
                FIPS 204 · ML-DSA-65
              </span>
            </div>
            <p className="text-xs text-muted">
              Post-Quantum HTTP 402 Settlement &amp; Verifiable Receipts on QDay Aevum
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2 rounded-md border border-line bg-canvas px-3 py-2 text-xs">
            <span
              className={`h-2 w-2 rounded-full ${gatewayOnline ? "bg-accent" : "bg-warn"}`}
              aria-hidden="true"
            />
            <span className="font-medium text-ink">{chainName}</span>
            <span className="font-mono tabular-nums text-muted">ID {chainId}</span>
            {info?.network.latestBlock && (
              <span className="hidden border-l border-line pl-2 font-mono tabular-nums text-muted sm:inline">
                #{Number(info.network.latestBlock).toLocaleString("en-US")}
              </span>
            )}
          </div>

          {contractHref && info?.network.contractAddress && (
            <a
              href={contractHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-line bg-elevated px-3 font-mono text-xs text-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
            >
              <span>Contract {shortenHex(info.network.contractAddress, 4, 4)}</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={loadingInfo}
            aria-label="Refresh chain and gateway telemetry"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-line bg-elevated text-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loadingInfo ? "animate-spin" : ""}`} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onConnectWallet}
            className="inline-flex h-10 items-center gap-2 rounded-md border border-line-strong bg-elevated px-3.5 text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
            {walletAddress ? (
              <span className="font-mono tabular-nums">{shortenHex(walletAddress, 4, 4)}</span>
            ) : (
              <span>Connect Wallet</span>
            )}
          </button>
        </div>
      </div>

      {walletError && (
        <div className="border-t border-danger/30 bg-danger/10 px-4 py-2 text-xs text-danger sm:px-6">
          <div className="mx-auto max-w-7xl">{walletError}</div>
        </div>
      )}
    </header>
  );
}

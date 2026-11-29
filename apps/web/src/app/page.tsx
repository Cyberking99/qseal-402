"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ShieldCheck, Terminal } from "lucide-react";
import { formatTusd8, type QSealReceipt } from "@qseal/core";
import { ReceiptLedger } from "@/components/ReceiptLedger";
import { ReceiptVerifier } from "@/components/ReceiptVerifier";
import { TopBar } from "@/components/TopBar";
import { X402Console } from "@/components/X402Console";
import { CLIENT_CONFIG } from "@/lib/client-config";
import type { GatewayInfo } from "@/lib/types";
import { connectBrowserWallet } from "@/lib/wallet";

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<"console" | "verifier">("console");
  const [info, setInfo] = useState<GatewayInfo | null>(null);
  const [receipts, setReceipts] = useState<QSealReceipt[]>([]);
  const [selectedReceipt, setSelectedReceipt] = useState<QSealReceipt | null>(null);
  const [gatewayOnline, setGatewayOnline] = useState(false);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [walletAddress, setWalletAddress] = useState<`0x${string}` | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);

  const loadGatewayData = useCallback(async () => {
    setLoadingInfo(true);
    try {
      const [infoRes, receiptsRes] = await Promise.all([
        fetch(`${CLIENT_CONFIG.gatewayUrl}/api/v1/info`, { cache: "no-store" }),
        fetch(`${CLIENT_CONFIG.gatewayUrl}/api/v1/receipts`, { cache: "no-store" }),
      ]);
      if (!infoRes.ok) throw new Error("Gateway info error");
      const infoJson = (await infoRes.json()) as GatewayInfo;
      setInfo(infoJson);
      setGatewayOnline(true);

      if (receiptsRes.ok) {
        const recJson = (await receiptsRes.json()) as { receipts: QSealReceipt[] };
        setReceipts(recJson.receipts ?? []);
      }
    } catch {
      setGatewayOnline(false);
    } finally {
      setLoadingInfo(false);
    }
  }, []);

  useEffect(() => {
    loadGatewayData();
  }, [loadGatewayData]);

  async function handleConnectWallet(): Promise<`0x${string}` | null> {
    setWalletError(null);
    try {
      const addr = await connectBrowserWallet(
        info?.network.chainId ?? CLIENT_CONFIG.chainId,
        info?.network.rpcUrl ?? CLIENT_CONFIG.rpcUrl,
        info?.network.explorerUrl ?? CLIENT_CONFIG.explorerUrl,
      );
      setWalletAddress(addr);
      return addr;
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : "Failed to connect wallet.");
      return null;
    }
  }

  function handleReceiptCreated(receipt: QSealReceipt) {
    setReceipts((prev) => [receipt, ...prev.filter((r) => r.invoiceId !== receipt.invoiceId)]);
    loadGatewayData();
  }

  function handleInspectReceipt(receipt: QSealReceipt) {
    setSelectedReceipt(receipt);
    setActiveTab("verifier");
  }

  const volumeDisplay = info?.metrics.totalVolumeSettled
    ? formatTusd8(info.metrics.totalVolumeSettled, "compact").display
    : "--";

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <TopBar
        info={info}
        gatewayOnline={gatewayOnline}
        loadingInfo={loadingInfo}
        walletAddress={walletAddress}
        walletError={walletError}
        onConnectWallet={handleConnectWallet}
        onRefresh={loadGatewayData}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Compact Protocol Summary + Live On-Chain Metrics Strip */}
        <section className="mb-6 flex flex-col justify-between gap-4 border-b border-line pb-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              Pay-per-call HTTP 402 APIs with NIST ML-DSA-65 receipts
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Every API quote is signed with post-quantum <code className="font-mono text-ink">ML-DSA-65</code> for
              Confirmation of Payee before <code className="font-mono text-ink">tUSD8</code> leaves the agent wallet,
              and every settled response anchors its cryptographic receipt hash on QDay Aevum.
            </p>
          </div>

          <dl className="grid grid-cols-3 gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-xs sm:gap-6">
            <div>
              <dt className="text-[11px] text-muted">Settled Calls</dt>
              <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-ink">
                {info ? Number(info.metrics.totalInvoicesPaid).toLocaleString("en-US") : "--"}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted">Anchored Receipts</dt>
              <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-accent">
                {info ? Number(info.metrics.totalReceiptsAnchored).toLocaleString("en-US") : "--"}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted">tUSD8 Settled</dt>
              <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-ink">
                {volumeDisplay}
              </dd>
            </div>
          </dl>
        </section>

        {/* Gateway Offline Notice (Verifier still works standalone!) */}
        {!loadingInfo && !gatewayOnline && (
          <div
            role="status"
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/40 bg-warn/10 px-4 py-3 text-xs text-ink"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
              <span>
                Gateway not reachable at{" "}
                <code className="font-mono">{CLIENT_CONFIG.gatewayUrl}</code>. Start it with{" "}
                <code className="font-mono">pnpm dev:gateway</code> to run live x402 settlements, or use the{" "}
                <strong>ML-DSA-65 Verifier &amp; Tamper Lab</strong> offline right now.
              </span>
            </div>
            <button
              type="button"
              onClick={loadGatewayData}
              className="h-9 rounded-md border border-warn/50 bg-canvas px-3 text-xs font-medium text-warn transition-colors hover:bg-warn/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warn"
            >
              Retry Connection
            </button>
          </div>
        )}

        {/* Workspace Navigation Tabs */}
        <div className="mb-6 flex items-center gap-2 border-b border-line" role="tablist" aria-label="QSeal 402 views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "console"}
            onClick={() => setActiveTab("console")}
            className={`inline-flex h-11 items-center gap-2 border-b-2 px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              activeTab === "console"
                ? "border-accent text-ink"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            <Terminal className="h-4 w-4" aria-hidden="true" />
            <span>Live x402 Console</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "verifier"}
            onClick={() => setActiveTab("verifier")}
            className={`inline-flex h-11 items-center gap-2 border-b-2 px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              activeTab === "verifier"
                ? "border-accent text-ink"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>ML-DSA-65 Verifier &amp; Tamper Lab</span>
          </button>
        </div>

        {/* Active View */}
        {activeTab === "console" ? (
          <>
            <X402Console
              info={info}
              gatewayOnline={gatewayOnline}
              walletAddress={walletAddress}
              onConnectWallet={handleConnectWallet}
              onReceiptCreated={handleReceiptCreated}
              onInspectReceipt={handleInspectReceipt}
            />
            <ReceiptLedger
              receipts={receipts}
              explorerUrl={info?.network.explorerUrl ?? CLIENT_CONFIG.explorerUrl}
              onInspect={handleInspectReceipt}
            />
          </>
        ) : (
          <ReceiptVerifier
            initialReceipt={selectedReceipt}
            latestReceipts={receipts}
            rpcUrl={info?.network.rpcUrl ?? CLIENT_CONFIG.rpcUrl}
            explorerUrl={info?.network.explorerUrl ?? CLIENT_CONFIG.explorerUrl}
          />
        )}

        <footer className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-5 text-xs text-subtle">
          <span>
            QSeal 402 · Built for QDay Aevum Builder Challenge #1 · Non-custodial tUSD8 + FIPS 204 ML-DSA-65
          </span>
          <span className="font-mono">
            On-chain hash anchoring today · Ready for QDay native PQ precompiles (2027)
          </span>
        </footer>
      </main>
    </div>
  );
}

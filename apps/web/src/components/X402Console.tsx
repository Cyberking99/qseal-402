"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Loader2,
  Play,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { createPublicClient, http } from "viem";
import {
  formatLatencyMs,
  formatPaymentHeader,
  formatTusd8,
  makeAevumChain,
  QSEAL402_ABI,
  shortenHex,
  verifySignedQuote,
  verifySignedReceiptLocally,
  type QSealQuote,
  type QSealReceipt,
} from "@qseal/core";
import { CLIENT_CONFIG, explorerAddressUrl, explorerTxUrl } from "@/lib/client-config";
import type { GatewayInfo, PaidEndpointInfo, ProtocolStepTrace, RunTraceResult } from "@/lib/types";
import { settleQuoteWithBrowserWallet } from "@/lib/wallet";

interface X402ConsoleProps {
  info: GatewayInfo | null;
  gatewayOnline: boolean;
  walletAddress: `0x${string}` | null;
  onConnectWallet: () => Promise<`0x${string}` | null>;
  onReceiptCreated: (receipt: QSealReceipt) => void;
  onInspectReceipt: (receipt: QSealReceipt) => void;
}

const FALLBACK_ENDPOINTS: PaidEndpointInfo[] = [
  {
    id: "market-oracle",
    path: "/api/v1/market-oracle",
    method: "POST",
    name: "Post-Quantum Market Oracle",
    tagline: "Signed spot reference price, spread, and block-anchored volatility snapshot.",
    priceBaseUnits: "50000",
    priceDisplay: "0.05 tUSD8",
    sampleBody: { pair: "QDAY/USD", venue: "aevum-spot" },
  },
  {
    id: "risk-screen",
    path: "/api/v1/risk-screen",
    method: "POST",
    name: "Quantum Exposure & Risk Screen",
    tagline: "Live Aevum inspection checking ECDSA key exposure, contract code, and PQ registry status.",
    priceBaseUnits: "100000",
    priceDisplay: "0.10 tUSD8",
    sampleBody: { address: CLIENT_CONFIG.tusd8Address },
  },
  {
    id: "research-brief",
    path: "/api/v1/research-brief",
    method: "POST",
    name: "On-Chain Agentic Telemetry Brief",
    tagline: "Structured settlement dossier combining live Aevum chain metrics and QSeal402 volume.",
    priceBaseUnits: "250000",
    priceDisplay: "0.25 tUSD8",
    sampleBody: { topic: "QDay Aevum x402 settlement readiness" },
  },
];

export function X402Console({
  info,
  gatewayOnline,
  walletAddress,
  onConnectWallet,
  onReceiptCreated,
  onInspectReceipt,
}: X402ConsoleProps) {
  const endpoints = info?.endpoints ?? FALLBACK_ENDPOINTS;
  const [selectedPath, setSelectedPath] = useState<string>("/api/v1/market-oracle");
  const [mode, setMode] = useState<"agent" | "wallet">("agent");

  // Endpoint-specific inputs
  const [pair, setPair] = useState("QDAY/USD");
  const [targetAddress, setTargetAddress] = useState<string>(CLIENT_CONFIG.tusd8Address);
  const [topic, setTopic] = useState("QDay Aevum x402 settlement readiness");

  const [running, setRunning] = useState(false);
  const [trace, setTrace] = useState<RunTraceResult | null>(null);
  const [expandedJson, setExpandedJson] = useState<"none" | "quote" | "response" | "receipt">("response");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (info && !info.demoAgent.enabled) {
      setMode("wallet");
    }
  }, [info]);

  const activeEndpoint = endpoints.find((e) => e.path === selectedPath) ?? endpoints[0];
  const explorerUrl = info?.network.explorerUrl ?? CLIENT_CONFIG.explorerUrl;
  const rpcUrl = info?.network.rpcUrl ?? CLIENT_CONFIG.rpcUrl;

  function buildPayload(): Record<string, unknown> {
    if (selectedPath === "/api/v1/market-oracle") {
      return { pair, venue: "aevum-spot" };
    }
    if (selectedPath === "/api/v1/risk-screen") {
      return { address: targetAddress.trim() || CLIENT_CONFIG.tusd8Address };
    }
    return { topic: topic.trim() || "QDay Aevum x402 settlement readiness" };
  }

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  }

  async function runAutonomousAgentFlow() {
    setRunning(true);
    setTrace({
      ok: false,
      steps: [
        {
          id: "running",
          title: "Executing live HTTP 402 -> ML-DSA-65 -> tUSD8 Settlement",
          status: "running",
          summary: `Agent calling ${activeEndpoint.path} and settling ${activeEndpoint.priceDisplay} on-chain...`,
        },
      ],
    });

    try {
      const resp = await fetch(`${CLIENT_CONFIG.gatewayUrl}/api/v1/demo/run-agent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: activeEndpoint.path,
          payload: buildPayload(),
        }),
      });
      const result = (await resp.json()) as RunTraceResult;
      if (!resp.ok || !result.ok) {
        setTrace({
          ok: false,
          steps: result.steps?.length
            ? result.steps
            : [
                {
                  id: "error",
                  title: "Execution Failed",
                  status: "error",
                  summary: result.error || `Gateway returned HTTP ${resp.status}`,
                },
              ],
          error: result.error || `Gateway returned HTTP ${resp.status}`,
        });
        return;
      }

      // Independent client-side browser verification of the returned ML-DSA-65 receipt
      if (result.receipt) {
        const browserVerify = verifySignedReceiptLocally(result.receipt);
        const updatedSteps: ProtocolStepTrace[] = [
          ...result.steps,
          {
            id: "browser-verify",
            title: "Zero-Trust Browser ML-DSA-65 Verification",
            status: browserVerify.valid ? "ok" : "error",
            durationMs: Number(browserVerify.durationMs.toFixed(1)),
            summary: browserVerify.valid
              ? `Verified 3,309 B FIPS 204 signature directly in your browser (${formatLatencyMs(browserVerify.durationMs)}).`
              : browserVerify.errors.join("; "),
          },
        ];
        setTrace({ ...result, steps: updatedSteps });
        onReceiptCreated(result.receipt);
      } else {
        setTrace(result);
      }
    } catch (err) {
      setTrace({
        ok: false,
        steps: [
          {
            id: "network-error",
            title: "Gateway Unreachable",
            status: "error",
            summary:
              err instanceof Error
                ? err.message
                : "Could not connect to the QSeal 402 gateway.",
          },
        ],
        error: "Could not reach gateway. Ensure pnpm dev:gateway is running.",
      });
    } finally {
      setRunning(false);
    }
  }

  async function runBrowserWalletFlow() {
    setRunning(true);
    const steps: ProtocolStepTrace[] = [];
    const payload = buildPayload();

    const pushStep = (step: ProtocolStepTrace) => {
      steps.push(step);
      setTrace({ ok: false, steps: [...steps] });
    };

    try {
      const account = walletAddress ?? (await onConnectWallet());
      if (!account) {
        throw new Error("Wallet connection cancelled.");
      }

      // 1. Call paid endpoint unpaid -> receive HTTP 402 + ML-DSA-65 signed quote
      const t1 = performance.now();
      const resp1 = await fetch(`${CLIENT_CONFIG.gatewayUrl}${activeEndpoint.path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body1 = (await resp1.json()) as { quote?: QSealQuote; error?: string };
      if (resp1.status !== 402 || !body1.quote) {
        throw new Error(body1.error || `Expected HTTP 402, got ${resp1.status}`);
      }
      const quote = body1.quote;
      pushStep({
        id: "challenge",
        title: "HTTP 402 Payment Required",
        status: "ok",
        durationMs: Number((performance.now() - t1).toFixed(1)),
        summary: `Received ML-DSA-65 signed quote for ${formatTusd8(quote.amount).display}.`,
        meta: { httpStatus: 402, invoiceId: quote.invoiceId, payee: quote.payee },
      });

      // 2. Verify quote signature locally in browser + Confirmation of Payee on-chain
      const t2 = performance.now();
      const quoteCheck = verifySignedQuote(quote);
      const chain = makeAevumChain(rpcUrl, quote.chainId);
      const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
      const onChainProvider = await publicClient.readContract({
        address: quote.contractAddress,
        abi: QSEAL402_ABI,
        functionName: "getProvider",
        args: [quote.payee],
      });
      const copMatch =
        onChainProvider.active &&
        onChainProvider.mlDsaPubKeyHash.toLowerCase() === quote.providerPubKeyHash.toLowerCase();

      if (!quoteCheck.valid || !copMatch) {
        throw new Error("Post-quantum Confirmation of Payee failed. Refusing to send tUSD8.");
      }
      pushStep({
        id: "cop-verify",
        title: "Browser ML-DSA-65 Quote & Confirmation of Payee",
        status: "ok",
        durationMs: Number((performance.now() - t2).toFixed(1)),
        summary: `Verified 3,309 B quote signature in browser (${formatLatencyMs(quoteCheck.durationMs)}) and matched on-chain key v${onChainProvider.keyVersion}.`,
      });

      // 3. Browser wallet approves tUSD8 & settles payInvoice
      const t3 = performance.now();
      const settled = await settleQuoteWithBrowserWallet({ account, quote, rpcUrl });
      pushStep({
        id: "settle",
        title: "Wallet tUSD8 Settlement Confirmed",
        status: "ok",
        durationMs: Number((performance.now() - t3).toFixed(1)),
        summary: `Settled ${formatTusd8(quote.amount).display} from ${shortenHex(account, 4, 4)} in block #${settled.blockNumber}.`,
        meta: {
          txHash: settled.payTxHash,
          approveTxHash: settled.approveTxHash,
          blockNumber: settled.blockNumber,
        },
      });

      // 4. Retry request with X-QSeal-Payment header -> HTTP 200 + anchored receipt
      const t4 = performance.now();
      const resp2 = await fetch(`${CLIENT_CONFIG.gatewayUrl}${activeEndpoint.path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-QSeal-Payment": formatPaymentHeader(quote.invoiceId, settled.payTxHash),
        },
        body: JSON.stringify(payload),
      });
      const body2 = (await resp2.json()) as {
        data?: Record<string, unknown>;
        receipt?: QSealReceipt;
        error?: string;
      };
      if (resp2.status !== 200 || !body2.receipt || !body2.data) {
        throw new Error(body2.error || `Expected HTTP 200, got ${resp2.status}`);
      }
      pushStep({
        id: "deliver-anchor",
        title: "HTTP 200 Delivery & On-Chain Receipt Anchor",
        status: "ok",
        durationMs: Number((performance.now() - t4).toFixed(1)),
        summary: "Gateway verified on-chain payment, served data, and anchored ML-DSA-65 receipt hash.",
        meta: { anchorTxHash: body2.receipt.anchorTxHash, receiptHash: body2.receipt.receiptHash },
      });

      // 5. Client-side ML-DSA-65 + On-Chain 4-way audit
      const t5 = performance.now();
      const localCheck = verifySignedReceiptLocally(body2.receipt);
      const [paid, keyMatches, receiptAnchored, receiptMatches] = await publicClient.readContract({
        address: body2.receipt.contractAddress,
        abi: QSEAL402_ABI,
        functionName: "verifyReceiptAnchor",
        args: [body2.receipt.invoiceId, body2.receipt.receiptHash, body2.receipt.providerPubKeyHash],
      });
      const allOk = localCheck.valid && paid && keyMatches && receiptAnchored && receiptMatches;
      pushStep({
        id: "browser-verify",
        title: "Zero-Trust Browser ML-DSA-65 + On-Chain Audit",
        status: allOk ? "ok" : "error",
        durationMs: Number((performance.now() - t5).toFixed(1)),
        summary: allOk
          ? `All 5 ML-DSA-65 cryptographic checks and 4 on-chain anchor checks passed (${formatLatencyMs(localCheck.durationMs)}).`
          : "Post-settlement verification check failed.",
      });

      setTrace({
        ok: allOk,
        quote,
        data: body2.data,
        receipt: body2.receipt,
        steps: [...steps],
      });
      onReceiptCreated(body2.receipt);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Wallet execution failed.";
      pushStep({
        id: "wallet-error",
        title: "Flow Halted",
        status: "error",
        summary: message,
      });
      setTrace({ ok: false, steps: [...steps], error: message });
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left 5 cols: Request Builder & Execution Controls */}
      <section className="space-y-4 lg:col-span-5" aria-label="Paid API request builder">
        <div className="rounded-lg border border-line bg-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-tight text-ink">1. Select Paid x402 Endpoint</h2>
            <span className="font-mono text-[11px] text-muted">Per-call · Non-custodial</span>
          </div>

          <div className="space-y-2" role="radiogroup" aria-label="Paid API endpoints">
            {endpoints.map((ep) => {
              const selected = ep.path === selectedPath;
              const formattedPrice = formatTusd8(ep.priceBaseUnits, "detailed");
              return (
                <button
                  key={ep.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setSelectedPath(ep.path)}
                  className={`w-full rounded-md border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                    selected
                      ? "border-accent bg-accent-soft"
                      : "border-line bg-canvas hover:border-line-strong"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-medium text-accent">POST</span>
                        <span className="text-sm font-medium text-ink">{ep.name}</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-muted">{ep.tagline}</p>
                    </div>
                    <span className="shrink-0 rounded border border-line bg-elevated px-2 py-1 font-mono text-xs font-medium tabular-nums text-ink">
                      {formattedPrice.display}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Dynamic Payload Form */}
          <div className="mt-5 border-t border-line pt-4">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">
              2. Request Parameters
            </h3>

            {selectedPath === "/api/v1/market-oracle" && (
              <div>
                <label htmlFor="oracle-pair" className="mb-1.5 block text-xs font-medium text-ink">
                  Market Pair
                </label>
                <select
                  id="oracle-pair"
                  value={pair}
                  onChange={(e) => setPair(e.target.value)}
                  className="h-10 w-full rounded-md border border-line-strong bg-canvas px-3 font-mono text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <option value="QDAY/USD">QDAY/USD — Aevum Reference</option>
                  <option value="ETH/USD">ETH/USD — Spot Index</option>
                  <option value="BTC/USD">BTC/USD — Spot Index</option>
                  <option value="USDC/USD">USDC/USD — Peg Monitor</option>
                </select>
              </div>
            )}

            {selectedPath === "/api/v1/risk-screen" && (
              <div>
                <label htmlFor="risk-address" className="mb-1.5 block text-xs font-medium text-ink">
                  Target Aevum Address (EOA or Contract)
                </label>
                <input
                  id="risk-address"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={targetAddress}
                  onChange={(e) => setTargetAddress(e.target.value)}
                  placeholder="0x..."
                  className="h-10 w-full rounded-md border border-line-strong bg-canvas px-3 font-mono text-xs text-ink placeholder:text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                />
                <p className="mt-1.5 text-[11px] text-muted">
                  Inspects live on-chain nonce (ECDSA public key exposure) and QSeal402 PQ registration.
                </p>
              </div>
            )}

            {selectedPath === "/api/v1/research-brief" && (
              <div>
                <label htmlFor="brief-topic" className="mb-1.5 block text-xs font-medium text-ink">
                  Intelligence Topic
                </label>
                <input
                  id="brief-topic"
                  type="text"
                  autoComplete="off"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Enter research brief topic"
                  className="h-10 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm text-ink placeholder:text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                />
              </div>
            )}
          </div>

          {/* Payer Mode Selector */}
          <div className="mt-5 border-t border-line pt-4">
            <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted">
              3. Settlement Payer
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode("agent")}
                disabled={Boolean(info && !info.demoAgent.enabled)}
                className={`flex h-11 items-center justify-center gap-2 rounded-md border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40 ${
                  mode === "agent"
                    ? "border-accent bg-accent-soft text-ink"
                    : "border-line bg-canvas text-muted hover:text-ink"
                }`}
              >
                <Bot className="h-4 w-4" aria-hidden="true" />
                <span>Autonomous Agent</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("wallet")}
                className={`flex h-11 items-center justify-center gap-2 rounded-md border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  mode === "wallet"
                    ? "border-accent bg-accent-soft text-ink"
                    : "border-line bg-canvas text-muted hover:text-ink"
                }`}
              >
                <Wallet className="h-4 w-4" aria-hidden="true" />
                <span>Browser Wallet</span>
              </button>
            </div>

            <div className="mt-2.5 flex items-center justify-between rounded-md border border-line bg-canvas px-3 py-2 text-xs">
              {mode === "agent" ? (
                <>
                  <span className="text-muted">
                    Agent {info?.demoAgent.address ? shortenHex(info.demoAgent.address, 4, 4) : "--"}
                  </span>
                  <span className="font-mono tabular-nums text-ink">
                    {info?.demoAgent.tusd8Balance
                      ? formatTusd8(info.demoAgent.tusd8Balance, "detailed").display
                      : "--"}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-muted">
                    {walletAddress ? `Wallet ${shortenHex(walletAddress, 4, 4)}` : "MetaMask not connected"}
                  </span>
                  <a
                    href={CLIENT_CONFIG.faucetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                  >
                    <span>Get tUSD8</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </>
              )}
            </div>
          </div>

          {/* Primary Action */}
          <button
            type="button"
            disabled={running || !gatewayOnline}
            onClick={mode === "agent" ? runAutonomousAgentFlow : runBrowserWalletFlow}
            className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-canvas transition-colors hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50"
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Settling &amp; Anchoring Receipt...</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>
                  Execute x402 Call ({formatTusd8(activeEndpoint.priceBaseUnits, "detailed").display})
                </span>
              </>
            )}
          </button>
        </div>

        {/* Provider Identity Card (Confirmation of Payee anchor) */}
        <div className="rounded-lg border border-line bg-surface p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Registered Payee Identity (CoP)
            </span>
            {info?.provider && (
              <span className="rounded border border-line bg-elevated px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-accent">
                Key v{info.provider.keyVersion}
              </span>
            )}
          </div>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Payee EVM</dt>
              <dd className="flex items-center gap-1.5 font-mono tabular-nums text-ink">
                {info?.provider.address ? (
                  <>
                    <span>{shortenHex(info.provider.address, 6, 4)}</span>
                    {explorerAddressUrl(explorerUrl, info.provider.address) && (
                      <a
                        href={explorerAddressUrl(explorerUrl, info.provider.address)!}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="View provider address on explorer"
                        className="text-muted hover:text-ink"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </>
                ) : (
                  "--"
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">ML-DSA-65 Key Hash</dt>
              <dd className="flex items-center gap-1.5 font-mono tabular-nums text-ink">
                <span>{shortenHex(info?.provider.pubKeyHash, 8, 6)}</span>
                {info?.provider.pubKeyHash && (
                  <button
                    type="button"
                    onClick={() => copyText("pqhash", info.provider.pubKeyHash)}
                    aria-label="Copy full ML-DSA-65 public key hash"
                    className="rounded p-1 text-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {copiedKey === "pqhash" ? (
                      <Check className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Payee Balance</dt>
              <dd className="font-mono tabular-nums text-ink">
                {info?.provider.tusd8Balance
                  ? formatTusd8(info.provider.tusd8Balance, "detailed").display
                  : "--"}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Right 7 cols: Live Protocol Execution Trace & Inspector */}
      <section className="rounded-lg border border-line bg-surface p-5 lg:col-span-7" aria-label="Live x402 execution trace">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-ink">
              Protocol Execution Trace
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              HTTP 402 quote &rarr; ML-DSA-65 CoP &rarr; Aevum tUSD8 settlement &rarr; On-chain anchor &rarr; Browser verify
            </p>
          </div>
          {trace?.receipt && (
            <button
              type="button"
              onClick={() => onInspectReceipt(trace.receipt!)}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-accent/50 bg-accent-soft px-3 text-xs font-semibold text-accent transition-colors hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span>Audit in Tamper Lab</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {!trace ? (
          <div className="flex min-h-[340px] flex-col items-center justify-center rounded-md border border-dashed border-line bg-canvas/50 p-8 text-center">
            <div className="rounded-md border border-line bg-elevated px-3 py-1 font-mono text-xs text-warn">
              HTTP 402 · READY
            </div>
            <p className="mt-3 max-w-md text-sm font-medium text-ink">
              No paid call executed yet
            </p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-muted">
              Select any API endpoint on the left and run an x402 call to inspect the live ML-DSA-65 signed quote, real tUSD8 settlement transaction, and anchored receipt proof.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <ol className="space-y-2.5">
              {trace.steps.map((step, index) => {
                const txHash =
                  typeof step.meta?.txHash === "string"
                    ? step.meta.txHash
                    : typeof step.meta?.anchorTxHash === "string"
                      ? step.meta.anchorTxHash
                      : null;
                const txHref = explorerTxUrl(explorerUrl, txHash);

                return (
                  <li
                    key={`${step.id}-${index}`}
                    className="rounded-md border border-line bg-canvas p-3.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <div className="mt-0.5 shrink-0">
                          {step.status === "ok" && (
                            <CheckCircle2 className="h-4 w-4 text-accent" aria-hidden="true" />
                          )}
                          {step.status === "running" && (
                            <Loader2 className="h-4 w-4 animate-spin text-warn" aria-hidden="true" />
                          )}
                          {step.status === "error" && (
                            <ShieldAlert className="h-4 w-4 text-danger" aria-hidden="true" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] text-subtle">
                              0{index + 1}
                            </span>
                            <span className="text-xs font-semibold text-ink">{step.title}</span>
                            {step.meta?.httpStatus === 402 && (
                              <span className="rounded bg-warn/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-warn">
                                402 PAYMENT REQUIRED
                              </span>
                            )}
                            {step.meta?.httpStatus === 200 && (
                              <span className="rounded bg-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-accent">
                                200 OK
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-muted">{step.summary}</p>
                          {txHash && (
                            <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted">
                              <span>tx: {shortenHex(txHash, 10, 8)}</span>
                              {txHref && (
                                <a
                                  href={txHref}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-accent hover:underline"
                                >
                                  <span>Explorer</span>
                                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {step.durationMs !== undefined && (
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-subtle">
                          {formatLatencyMs(step.durationMs)}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>

            {/* Expandable Artifact Payload Inspector */}
            {(trace.data || trace.quote || trace.receipt) && (
              <div className="mt-4 rounded-md border border-line bg-canvas">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: "response", label: "API Response", available: Boolean(trace.data) },
                        { id: "quote", label: "402 Quote", available: Boolean(trace.quote) },
                        { id: "receipt", label: "ML-DSA Receipt", available: Boolean(trace.receipt) },
                      ] as const
                    )
                      .filter((t) => t.available)
                      .map((tab) => {
                        const active = expandedJson === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setExpandedJson(active ? "none" : tab.id)}
                            className={`inline-flex h-8 items-center gap-1 rounded px-2.5 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                              active
                                ? "bg-elevated text-ink"
                                : "text-muted hover:text-ink"
                            }`}
                          >
                            {active ? (
                              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{tab.label}</span>
                          </button>
                        );
                      })}
                  </div>

                  {expandedJson !== "none" && (
                    <button
                      type="button"
                      onClick={() => {
                        const obj =
                          expandedJson === "response"
                            ? trace.data
                            : expandedJson === "quote"
                              ? trace.quote
                              : trace.receipt;
                        copyText("json", JSON.stringify(obj, null, 2));
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded border border-line px-2.5 text-xs text-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {copiedKey === "json" ? (
                        <Check className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedKey === "json" ? "Copied" : "Copy JSON"}</span>
                    </button>
                  )}
                </div>

                {expandedJson !== "none" && (
                  <pre className="max-h-72 overflow-auto p-3.5 font-mono text-xs leading-relaxed text-ink">
                    {JSON.stringify(
                      expandedJson === "response"
                        ? trace.data
                        : expandedJson === "quote"
                          ? trace.quote
                          : trace.receipt,
                      null,
                      2,
                    )}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

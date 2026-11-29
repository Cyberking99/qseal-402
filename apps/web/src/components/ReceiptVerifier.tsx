"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FlaskConical,
  Loader2,
  RotateCcw,
  ShieldCheck,
  ShieldX,
} from "lucide-react";
import { createPublicClient, http } from "viem";
import {
  formatBytes,
  formatLatencyMs,
  formatTusd8,
  makeAevumChain,
  QSEAL402_ABI,
  shortenHex,
  verifySignedReceiptLocally,
  type LocalReceiptVerificationResult,
  type QSealReceipt,
} from "@qseal/core";
import { CLIENT_CONFIG, explorerTxUrl } from "@/lib/client-config";
import { buildBrowserSampleReceipt } from "@/lib/sample-receipt";

interface ReceiptVerifierProps {
  initialReceipt: QSealReceipt | null;
  latestReceipts: QSealReceipt[];
  rpcUrl: string;
  explorerUrl: string;
}

interface OnChainAuditResult {
  status: "idle" | "checking" | "checked" | "unavailable";
  paid: boolean;
  keyMatches: boolean;
  receiptAnchored: boolean;
  receiptMatches: boolean;
  durationMs?: number;
  error?: string;
}

export function ReceiptVerifier({
  initialReceipt,
  latestReceipts,
  rpcUrl,
  explorerUrl,
}: ReceiptVerifierProps) {
  const [originalReceipt, setOriginalReceipt] = useState<QSealReceipt | null>(initialReceipt);
  const [jsonText, setJsonText] = useState<string>("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [tamperLabel, setTamperLabel] = useState<string | null>(null);
  const [localResult, setLocalResult] = useState<LocalReceiptVerificationResult | null>(null);
  const [onChain, setOnChain] = useState<OnChainAuditResult>({
    status: "idle",
    paid: false,
    keyMatches: false,
    receiptAnchored: false,
    receiptMatches: false,
  });
  const [copied, setCopied] = useState(false);

  const loadReceiptObject = useCallback((receipt: QSealReceipt, isReset = false) => {
    if (!isReset) {
      setOriginalReceipt(receipt);
    }
    setTamperLabel(null);
    setJsonText(JSON.stringify(receipt, null, 2));
  }, []);

  // Load initialReceipt whenever passed from console/ledger, or generate an offline ML-DSA-65 sample once
  useEffect(() => {
    if (initialReceipt) {
      loadReceiptObject(initialReceipt);
    } else if (!jsonText) {
      const target = latestReceipts[0] ?? buildBrowserSampleReceipt();
      loadReceiptObject(target);
    }
  }, [initialReceipt, latestReceipts, jsonText, loadReceiptObject]);

  // Run real browser-side ML-DSA-65 verification + live RPC on-chain check whenever JSON changes
  useEffect(() => {
    if (!jsonText.trim()) {
      setParseError(null);
      setLocalResult(null);
      return;
    }

    let parsed: QSealReceipt;
    try {
      parsed = JSON.parse(jsonText) as QSealReceipt;
      setParseError(null);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "Invalid JSON syntax");
      setLocalResult(null);
      setOnChain({
        status: "idle",
        paid: false,
        keyMatches: false,
        receiptAnchored: false,
        receiptMatches: false,
      });
      return;
    }

    const verified = verifySignedReceiptLocally(parsed);
    setLocalResult(verified);

    let cancelled = false;
    async function checkChain() {
      if (!parsed.contractAddress || !parsed.invoiceId || !parsed.receiptHash || !parsed.providerPubKeyHash) {
        setOnChain({
          status: "unavailable",
          paid: false,
          keyMatches: false,
          receiptAnchored: false,
          receiptMatches: false,
          error: "Missing contractAddress, invoiceId, receiptHash, or providerPubKeyHash.",
        });
        return;
      }

      setOnChain((prev) => ({ ...prev, status: "checking", error: undefined }));
      const start = performance.now();
      try {
        const targetRpc = parsed.chainId === 31337 ? "http://127.0.0.1:8545" : rpcUrl || CLIENT_CONFIG.rpcUrl;
        const chain = makeAevumChain(targetRpc, parsed.chainId || CLIENT_CONFIG.chainId);
        const client = createPublicClient({ chain, transport: http(targetRpc) });
        const [paid, keyMatches, receiptAnchored, receiptMatches] = await client.readContract({
          address: parsed.contractAddress,
          abi: QSEAL402_ABI,
          functionName: "verifyReceiptAnchor",
          args: [parsed.invoiceId, verified.computed.receiptHash, parsed.providerPubKeyHash],
        });
        if (!cancelled) {
          setOnChain({
            status: "checked",
            paid,
            keyMatches,
            receiptAnchored,
            receiptMatches,
            durationMs: performance.now() - start,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setOnChain({
            status: "unavailable",
            paid: false,
            keyMatches: false,
            receiptAnchored: false,
            receiptMatches: false,
            durationMs: performance.now() - start,
            error:
              err instanceof Error
                ? `RPC anchor check unavailable (${err.message.slice(0, 90)})`
                : "RPC anchor check unavailable",
          });
        }
      }
    }

    checkChain();
    return () => {
      cancelled = true;
    };
  }, [jsonText, rpcUrl]);

  function applyTamper(kind: "amount" | "payload" | "payee") {
    if (!originalReceipt) return;
    const cloned = JSON.parse(JSON.stringify(originalReceipt)) as QSealReceipt;

    if (kind === "amount") {
      cloned.amount = (BigInt(cloned.amount) + 10_000n).toString();
      setTamperLabel("Tampered: inflated payment amount by +0.01 tUSD8");
    } else if (kind === "payload") {
      cloned.responsePayload = {
        ...cloned.responsePayload,
        tamperedField: "FORGED_BY_MITM",
        ...(cloned.responsePayload.priceUsd ? { priceUsd: "999.9999" } : {}),
      };
      setTamperLabel("Tampered: altered API response data after signing");
    } else {
      cloned.payee = "0x000000000000000000000000000000000000dEaD";
      setTamperLabel("Tampered: swapped payee address to attacker address");
    }

    setJsonText(JSON.stringify(cloned, null, 2));
  }

  let parsedReceipt: QSealReceipt | null = null;
  try {
    parsedReceipt = jsonText ? (JSON.parse(jsonText) as QSealReceipt) : null;
  } catch {
    parsedReceipt = null;
  }

  const allOnChainOk =
    onChain.status === "checked" &&
    onChain.paid &&
    onChain.keyMatches &&
    onChain.receiptAnchored &&
    onChain.receiptMatches;

  const overallState: "verified" | "local-only" | "invalid" =
    !localResult || !localResult.valid
      ? "invalid"
      : allOnChainOk
        ? "verified"
        : onChain.status === "checked" && !allOnChainOk
          ? "local-only"
          : "local-only";

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left 6 cols: Receipt Input & Tamper Lab */}
      <section className="space-y-4 lg:col-span-6" aria-label="Receipt JSON and tamper lab">
        <div className="rounded-lg border border-line bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-ink">
                Post-Quantum Receipt JSON
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                Verified 100% locally in your browser with @noble/post-quantum (FIPS 204 ML-DSA-65).
              </p>
            </div>
            <div className="flex items-center gap-2">
              {latestReceipts.length > 0 && (
                <button
                  type="button"
                  onClick={() => loadReceiptObject(latestReceipts[0])}
                  className="h-9 rounded-md border border-line bg-elevated px-2.5 text-xs font-medium text-ink transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Load Latest Live
                </button>
              )}
              <button
                type="button"
                onClick={() => loadReceiptObject(buildBrowserSampleReceipt())}
                className="h-9 rounded-md border border-line bg-elevated px-2.5 text-xs font-medium text-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Generate Offline Sample
              </button>
            </div>
          </div>

          {/* Interactive Tamper Lab */}
          <div className="mt-4 rounded-md border border-line bg-canvas p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <FlaskConical className="h-3.5 w-3.5 text-warn" aria-hidden="true" />
                <span>Tamper Lab</span>
              </div>
              <span className="text-[11px] text-muted">Mutate a single field to test cryptographic rejection</span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!originalReceipt}
                onClick={() => applyTamper("amount")}
                className="h-9 rounded border border-danger/35 bg-danger/10 px-2.5 text-xs font-medium text-danger transition-colors hover:bg-danger/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger disabled:opacity-40"
              >
                Alter Amount (+0.01)
              </button>
              <button
                type="button"
                disabled={!originalReceipt}
                onClick={() => applyTamper("payload")}
                className="h-9 rounded border border-danger/35 bg-danger/10 px-2.5 text-xs font-medium text-danger transition-colors hover:bg-danger/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger disabled:opacity-40"
              >
                Mutate API Payload
              </button>
              <button
                type="button"
                disabled={!originalReceipt}
                onClick={() => applyTamper("payee")}
                className="h-9 rounded border border-danger/35 bg-danger/10 px-2.5 text-xs font-medium text-danger transition-colors hover:bg-danger/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger disabled:opacity-40"
              >
                Swap Payee
              </button>
              <button
                type="button"
                disabled={!originalReceipt || !tamperLabel}
                onClick={() => originalReceipt && loadReceiptObject(originalReceipt, true)}
                className="inline-flex h-9 items-center gap-1.5 rounded border border-line-strong bg-elevated px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Restore Valid</span>
              </button>
            </div>
            {tamperLabel && (
              <p className="mt-2 font-mono text-[11px] text-danger">{tamperLabel}</p>
            )}
          </div>

          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="receipt-json-input" className="text-xs font-medium text-ink">
                Signed Receipt Document
              </label>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(jsonText);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex h-8 items-center gap-1 rounded px-2 text-xs text-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copied ? "Copied" : "Copy Raw"}</span>
              </button>
            </div>
            <textarea
              id="receipt-json-input"
              rows={15}
              spellCheck={false}
              value={jsonText}
              onChange={(e) => {
                setTamperLabel("Edited manually");
                setJsonText(e.target.value);
              }}
              className="w-full rounded-md border border-line-strong bg-canvas p-3 font-mono text-xs leading-relaxed text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
            {parseError && (
              <p className="mt-1.5 font-mono text-xs text-danger">JSON parse error: {parseError}</p>
            )}
          </div>
        </div>
      </section>

      {/* Right 6 cols: Two-Layer Cryptographic Audit Report */}
      <section className="space-y-4 lg:col-span-6" aria-label="Cryptographic verification results">
        {/* Verdict Banner */}
        <div
          className={`rounded-lg border p-5 ${
            overallState === "verified"
              ? "border-accent/40 bg-accent-soft"
              : overallState === "invalid"
                ? "border-danger/40 bg-danger/10"
                : "border-warn/40 bg-warn/10"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              {overallState === "verified" && (
                <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-accent" aria-hidden="true" />
              )}
              {overallState === "invalid" && (
                <ShieldX className="mt-0.5 h-6 w-6 shrink-0 text-danger" aria-hidden="true" />
              )}
              {overallState === "local-only" && (
                <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-warn" aria-hidden="true" />
              )}
              <div>
                <h2 className="text-base font-semibold tracking-tight text-ink">
                  {overallState === "verified" && "Post-Quantum & On-Chain Verified"}
                  {overallState === "invalid" && "Verification Failed — Tampering Detected"}
                  {overallState === "local-only" && "ML-DSA-65 Valid · Not Anchored On-Chain"}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {overallState === "verified" &&
                    "Both the 3,309-byte NIST FIPS 204 ML-DSA-65 signature and the QDay Aevum on-chain receipt commitment match."}
                  {overallState === "invalid" &&
                    "The receipt failed client-side ML-DSA-65 lattice verification or hash binding checks."}
                  {overallState === "local-only" &&
                    "The ML-DSA-65 signature is mathematically valid in your browser, but no matching settlement anchor was found on-chain (e.g., offline sample receipt)."}
                </p>
              </div>
            </div>
            {localResult && (
              <span className="shrink-0 rounded border border-line bg-canvas px-2 py-1 font-mono text-xs tabular-nums text-ink">
                {formatLatencyMs(localResult.durationMs)}
              </span>
            )}
          </div>

          {parsedReceipt && (
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-line/60 pt-3 text-xs">
              <div>
                <div className="text-[11px] text-muted">Amount</div>
                <div className="mt-0.5 font-mono font-medium tabular-nums text-ink">
                  {formatTusd8(parsedReceipt.amount, "detailed").display}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">Signature Size</div>
                <div className="mt-0.5 font-mono font-medium tabular-nums text-ink">
                  {formatBytes(localResult?.signatureBytes ?? 3309)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">Public Key Size</div>
                <div className="mt-0.5 font-mono font-medium tabular-nums text-ink">
                  {formatBytes(localResult?.publicKeyBytes ?? 1952)}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Layer 1: Client-Side FIPS 204 ML-DSA-65 Matrix */}
        <div className="rounded-lg border border-line bg-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Layer 1 · Browser FIPS 204 ML-DSA-65 Audit
            </h3>
            <span className="font-mono text-[11px] text-subtle">Zero Backend Trust</span>
          </div>

          <ul className="space-y-2 text-xs">
            {[
              {
                label: "ML-DSA-65 lattice signature valid (3,309 B)",
                ok: localResult?.checks.mlDsaSignatureValid ?? false,
              },
              {
                label: "Provider pubkey matches keccak256(1,952 B pk)",
                ok: localResult?.checks.pubKeyHashMatches ?? false,
              },
              {
                label: "API responsePayload hash matches signed responseHash",
                ok: localResult?.checks.responseHashMatches ?? false,
              },
              {
                label: "Canonical receipt JSON matches receiptHash",
                ok: localResult?.checks.receiptHashMatches ?? false,
              },
              {
                label: "keccak256(receiptSignature) matches signatureHash",
                ok: localResult?.checks.signatureHashMatches ?? false,
              },
            ].map((row) => (
              <li
                key={row.label}
                className="flex items-center justify-between rounded border border-line bg-canvas px-3 py-2"
              >
                <span className="text-ink">{row.label}</span>
                <span
                  className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                    row.ok ? "text-accent" : "text-danger"
                  }`}
                >
                  {row.ok ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>PASS</span>
                    </>
                  ) : (
                    <>
                      <ShieldX className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>FAIL</span>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>

          {localResult && localResult.errors.length > 0 && (
            <div className="mt-3 rounded border border-danger/30 bg-danger/10 p-3 font-mono text-[11px] text-danger">
              {localResult.errors.map((err, i) => (
                <div key={i}>• {err}</div>
              ))}
            </div>
          )}
        </div>

        {/* Layer 2: Live On-Chain Anchor Verification */}
        <div className="rounded-lg border border-line bg-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Layer 2 · On-Chain QSeal402 Anchor (Chain {parsedReceipt?.chainId ?? CLIENT_CONFIG.chainId})
            </h3>
            {onChain.status === "checking" ? (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                <span>Querying RPC</span>
              </span>
            ) : (
              <span className="font-mono text-[11px] tabular-nums text-subtle">
                {formatLatencyMs(onChain.durationMs)}
              </span>
            )}
          </div>

          <ul className="space-y-2 text-xs">
            {[
              { label: "Invoice paid on-chain in tUSD8", ok: onChain.paid },
              { label: "Payee ML-DSA-65 key hash matched at payment (CoP)", ok: onChain.keyMatches },
              { label: "Receipt commitment anchored by payee", ok: onChain.receiptAnchored },
              { label: "On-chain receiptHash matches computed receipt", ok: onChain.receiptMatches },
            ].map((row) => (
              <li
                key={row.label}
                className="flex items-center justify-between rounded border border-line bg-canvas px-3 py-2"
              >
                <span className="text-ink">{row.label}</span>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    onChain.status === "checked"
                      ? row.ok
                        ? "text-accent"
                        : "text-danger"
                      : "text-subtle"
                  }`}
                >
                  {onChain.status === "checked" ? (row.ok ? "PASS" : "FAIL") : "--"}
                </span>
              </li>
            ))}
          </ul>

          {onChain.error && (
            <p className="mt-2.5 text-xs text-warn">{onChain.error}</p>
          )}

          {parsedReceipt && (
            <div className="mt-3 flex flex-wrap gap-3 border-t border-line pt-3 font-mono text-[11px] text-muted">
              <span>Invoice: {shortenHex(parsedReceipt.invoiceId, 8, 6)}</span>
              {explorerTxUrl(explorerUrl, parsedReceipt.txHash) && (
                <a
                  href={explorerTxUrl(explorerUrl, parsedReceipt.txHash)!}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                >
                  <span>Payment Tx</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
              {explorerTxUrl(explorerUrl, parsedReceipt.anchorTxHash) && (
                <a
                  href={explorerTxUrl(explorerUrl, parsedReceipt.anchorTxHash)!}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                >
                  <span>Anchor Tx</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

"use client";

import { ExternalLink, ShieldCheck } from "lucide-react";
import { formatTusd8, shortenHex, type QSealReceipt } from "@qseal/core";
import { explorerTxUrl } from "@/lib/client-config";

interface ReceiptLedgerProps {
  receipts: QSealReceipt[];
  explorerUrl: string;
  onInspect: (receipt: QSealReceipt) => void;
}

export function ReceiptLedger({ receipts, explorerUrl, onInspect }: ReceiptLedgerProps) {
  return (
    <section className="mt-8 rounded-lg border border-line bg-surface" aria-label="Settled post-quantum receipt ledger">
      <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-ink">
            Settled Post-Quantum Receipt Ledger
          </h2>
          <p className="text-xs text-muted">
            Recent HTTP 402 settlements signed with ML-DSA-65 and anchored on QSeal402.
          </p>
        </div>
        <span className="font-mono text-xs tabular-nums text-muted">
          {receipts.length} {receipts.length === 1 ? "receipt" : "receipts"}
        </span>
      </div>

      {receipts.length === 0 ? (
        <div className="px-5 py-10 text-center text-xs text-muted">
          No receipts recorded on this gateway yet. Execute a paid x402 call above to generate your first ML-DSA-65 anchored receipt.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line bg-canvas/50 font-mono text-[11px] uppercase tracking-wider text-subtle">
                <th className="px-5 py-2.5 font-medium">Invoice ID</th>
                <th className="px-4 py-2.5 font-medium">Endpoint</th>
                <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                <th className="px-4 py-2.5 font-medium">Payer</th>
                <th className="px-4 py-2.5 font-medium">Anchor Tx</th>
                <th className="px-5 py-2.5 text-right font-medium">Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {receipts.map((receipt) => {
                const anchorHref = explorerTxUrl(explorerUrl, receipt.anchorTxHash);
                return (
                  <tr
                    key={receipt.invoiceId}
                    className="transition-colors hover:bg-elevated/60"
                  >
                    <td className="px-5 py-3 font-mono tabular-nums text-ink">
                      {shortenHex(receipt.invoiceId, 8, 6)}
                    </td>
                    <td className="px-4 py-3 font-mono text-muted">{receipt.endpoint}</td>
                    <td className="px-4 py-3 text-right font-mono font-medium tabular-nums text-ink">
                      {formatTusd8(receipt.amount, "detailed").display}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-muted">
                      {shortenHex(receipt.payer, 4, 4)}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-muted">
                      {anchorHref ? (
                        <a
                          href={anchorHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-accent hover:underline"
                        >
                          <span>{shortenHex(receipt.anchorTxHash, 6, 4)}</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ) : (
                        shortenHex(receipt.anchorTxHash, 6, 4)
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onInspect(receipt)}
                        className="inline-flex h-8 items-center gap-1.5 rounded border border-line-strong bg-elevated px-2.5 text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                        <span>Verify</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * Display-only number & hex formatting utilities following crypto precision rules:
 * - Never renders NaN, undefined, Infinity, or -0.00
 * - Never uses scientific notation
 * - Preserves raw decimal values for clipboard copy
 */

export function baseUnitsToDecimalString(baseUnits: string | bigint | null | undefined, decimals = 6): string {
  if (baseUnits === null || baseUnits === undefined) return "0";
  try {
    const raw = typeof baseUnits === "bigint" ? baseUnits : BigInt(baseUnits);
    const negative = raw < 0n;
    const abs = negative ? -raw : raw;
    const factor = 10n ** BigInt(decimals);
    const whole = abs / factor;
    const frac = abs % factor;
    if (frac === 0n) return `${negative ? "-" : ""}${whole.toString()}`;
    const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
    return `${negative ? "-" : ""}${whole.toString()}.${fracStr}`;
  } catch {
    return "0";
  }
}

export function formatTusd8(
  baseUnits: string | bigint | null | undefined,
  mode: "compact" | "detailed" = "detailed",
  decimals = 6,
): { display: string; raw: string } {
  if (baseUnits === null || baseUnits === undefined) {
    return { display: "--", raw: "" };
  }
  const raw = baseUnitsToDecimalString(baseUnits, decimals);
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    return { display: "--", raw: "" };
  }
  if (num === 0) {
    return { display: "0.00 tUSD8", raw: "0" };
  }
  const abs = Math.abs(num);
  if (abs < 0.0001) {
    return { display: "<0.0001 tUSD8", raw };
  }
  if (mode === "compact" && abs >= 1_000_000) {
    return { display: `${(num / 1_000_000).toFixed(2)}M tUSD8`, raw };
  }
  if (mode === "compact" && abs >= 1_000) {
    return { display: `${(num / 1_000).toFixed(2)}K tUSD8`, raw };
  }

  const maxFractionDigits = mode === "detailed" ? 4 : 2;
  const minFractionDigits = 2;
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: minFractionDigits,
    maximumFractionDigits: maxFractionDigits,
  }).format(Object.is(num, -0) ? 0 : num);

  return { display: `${formatted} tUSD8`, raw };
}

export function formatLatencyMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "--";
  if (ms < 1) return "<1 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "--";
  return `${new Intl.NumberFormat("en-US").format(Math.round(bytes))} B`;
}

export function shortenHex(hex: string | null | undefined, head = 6, tail = 4): string {
  if (!hex) return "--";
  if (hex.length <= head + tail + 2) return hex;
  return `${hex.slice(0, head + 2)}...${hex.slice(-tail)}`;
}

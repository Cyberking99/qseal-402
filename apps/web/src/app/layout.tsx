import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "QSeal 402 — Post-Quantum x402 Gateway & ML-DSA-65 Receipt Verifier",
  description:
    "Pay-per-call HTTP 402 stablecoin settlement on QDay Aevum (tUSD8) with NIST FIPS 204 ML-DSA-65 Confirmation of Payee and client-side verifiable receipts.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-canvas font-sans text-ink antialiased">{children}</body>
    </html>
  );
}

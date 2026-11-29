# QSeal 402

**Post-Quantum HTTP 402 (`x402`) API Gateway & Verifiable NIST FIPS 204 `ML-DSA-65` Receipt Protocol on QDay Aevum**

Built for the **QDay × DoraHacks Aevum Builder Challenge #1** (`Chain ID 44005`, `tUSD8`).

---

## Why QSeal 402?

Autonomous AI agents paying APIs per call via HTTP `402 Payment Required` (`x402`) face two cryptographic gaps:

1. **Pre-Payment Confirmation of Payee (CoP):** Before an agent sends `tUSD8`, how does it prove the `402` quote actually came from the intended provider — using signatures that remain authentic in the post-quantum era?
2. **Post-Payment Verifiable Receipts ("Harvest Now, Forge Later"):** Commercial API receipts (market quotes, compliance checks, research outputs) need to remain provably authentic for years, beyond the window where classical ECDSA signatures can be forged by quantum computers.

**QSeal 402** solves both without waiting for native EVM post-quantum precompiles:
- **On-chain (`QSeal402.sol` on QDay Aevum `44005`):** Registers each provider's `keccak256(ML-DSA-65 public key)` with key-rotation history, settles `tUSD8` non-custodially directly from payer to payee while enforcing Confirmation of Payee (`expectedProviderKeyHash`), blocks invoice replay/expiry, and anchors immutable `(receiptHash, responseHash, signatureHash)` commitments.
- **Off-chain / Client-side (`@noble/post-quantum` FIPS 204 `ML-DSA-65`):** Signs every HTTP `402` quote and every HTTP `200` receipt with real **ML-DSA-65** keys (`1,952`-byte public key, `3,309`-byte signature), verified independently in the CLI agent or directly in the user's browser with zero backend trust.

> **Honest EVM boundary:** Full lattice-based `ML-DSA-65` signature verification does not yet fit within EVM contract gas limits prior to QDay's planned native post-quantum precompiles (2027). QSeal 402 verifies `ML-DSA-65` signatures off-chain / client-side and anchors public-key hashes, invoice settlements, and receipt hashes immutably on-chain.

---

## End-to-End Flow

1. **Unpaid Request &rarr; `HTTP 402 Payment Required`:** Agent sends `POST /api/v1/market-oracle` (or `/risk-screen`, `/research-brief`). Gateway returns `402` with a canonical `tUSD8` invoice signed using `ML-DSA-65`.
2. **Post-Quantum Confirmation of Payee:** Agent verifies the `3,309`-byte `ML-DSA-65` quote signature locally AND checks `QSeal402.getProvider(payee)` on-chain to verify the key hash matches.
3. **Non-Custodial `tUSD8` Settlement:** Agent approves `tUSD8` and calls `QSeal402.payInvoice(...)`. Funds move directly from payer to payee; the contract stores the `PaymentRecord` and reverts if the key hash mismatches, the invoice expired, or it was already paid.
4. **Paid Retry &rarr; `HTTP 200 OK` + Anchored Receipt:** Agent retries with `X-QSeal-Payment: <invoiceId>:<txHash>`. Gateway verifies on-chain settlement, executes the live Aevum API endpoint, signs a canonical `QSealReceipt` with `ML-DSA-65`, anchors `(receiptHash, responseHash, signatureHash)` on-chain via `anchorReceipt(...)`, and returns `{ data, receipt }`.
5. **Zero-Trust Audit & Tamper Lab:** Anyone pastes the receipt into the web **ML-DSA-65 Verifier** (or CLI) to verify all 5 client-side FIPS 204 cryptographic checks AND all 4 live on-chain `verifyReceiptAnchor(...)` checks — or mutates any field in the **Tamper Lab** to watch verification fail immediately.

---

## Repository Structure

```
project/
├── contracts/          # Foundry project (Solidity 0.8.28, shanghai EVM)
│   ├── src/QSeal402.sol
│   ├── src/MockTUSD8.sol
│   ├── test/QSeal402.t.sol   # 8 unit + 256-run fuzz tests
│   └── script/Deploy.s.sol
├── packages/core/      # @qseal/core — ML-DSA-65 crypto, canonical x402 schemas, ABIs (Node + Browser)
├── apps/gateway/       # Express HTTP 402 API gateway (3 live endpoints) + CLI Agent script
├── apps/web/           # Next.js 15 + Tailwind interactive x402 Console & Browser ML-DSA-65 Verifier
└── scripts/            # One-command Aevum deploy/verify & full E2E smoke test
```

---

## Verified QDay Aevum Testnet Parameters

| Parameter | Value |
|---|---|
| Network | QDay Aevum Testnet (`cdk-erigon` validium) |
| Chain ID | `44005` (`0xabe5`) |
| RPC URL | `https://rpc-test.qday.info` |
| Block Explorer | `https://explorer-test.qday.info` |
| Faucet | `https://faucet.qday.info/en` (or `/faucet` in QDay Discord) |
| `tUSD8` Contract | `0x456569838f1d43009A91ebA4263147Afd7233483` (`ERC-20`, `6` decimals) |
| Solidity Target | `0.8.28`, `evm_version = "shanghai"`, optimizer `200` runs |

---

## Quickstart

### 1. Install & Run All Tests
```bash
cd project
pnpm install
pnpm test
```

### 2. Run Full End-to-End Local Smoke Test (Anvil + Contracts + Gateway + Agent)
```bash
bash scripts/e2e-smoke.sh
```

### 3. Deploy & Verify on QDay Aevum Testnet (`44005`)
1. Fund your provider wallet with `tQDAY` (and your agent wallet with `tQDAY` + `tUSD8`) at https://faucet.qday.info/en.
2. Copy `.env.example` to `.env` and generate a fresh `ML-DSA-65` provider keypair:
   ```bash
   cp .env.example .env
   pnpm keygen
   ```
3. Add `PROVIDER_PRIVATE_KEY`, `PROVIDER_PQ_SEED`, `PROVIDER_PQ_KEY_HASH`, and `AGENT_PRIVATE_KEY` to `.env`, then deploy and verify on Blockscout:
   ```bash
   bash scripts/deploy-aevum.sh
   ```
4. Set `QSEAL_CONTRACT_ADDRESS` and `NEXT_PUBLIC_QSEAL_CONTRACT_ADDRESS` in `.env`, then start the gateway and web console:
   ```bash
   pnpm dev:gateway
   # In a second terminal:
   pnpm dev:web
   ```
5. Open http://localhost:3000 (or run the standalone terminal agent via `pnpm agent:demo /api/v1/market-oracle QDAY/USD`).

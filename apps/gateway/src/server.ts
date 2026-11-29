import cors from "cors";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  stringToBytes,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  baseUnitsToDecimalString,
  createSignedQuote,
  createSignedReceipt,
  ERC20_ABI,
  formatPaymentHeader,
  generateMlDsa65KeyPair,
  hashCanonicalPayload,
  makeAevumChain,
  ML_DSA_65_ALGORITHM,
  ML_DSA_65_SIZES,
  parsePaymentHeader,
  QSEAL402_ABI,
  QSEAL_PROTOCOL_VERSION,
  verifySignedQuote,
  verifySignedReceiptLocally,
  type QSealQuote,
  type QSealReceipt,
} from "@qseal/core";
import { loadGatewayConfig } from "./config.js";
import { executePaidEndpoint, findEndpointByPath, PAID_ENDPOINTS } from "./endpoints.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RECEIPTS_FILE = path.resolve(__dirname, "../data/receipts.json");

interface PendingQuoteEntry {
  quote: QSealQuote;
  endpointId: string;
  requestHash: Hex;
}

function loadPersistedReceipts(): Map<Hex, QSealReceipt> {
  const map = new Map<Hex, QSealReceipt>();
  try {
    if (!fs.existsSync(RECEIPTS_FILE)) return map;
    const raw = JSON.parse(fs.readFileSync(RECEIPTS_FILE, "utf8")) as QSealReceipt[];
    for (const item of raw) {
      if (item?.invoiceId) {
        map.set(item.invoiceId.toLowerCase() as Hex, item);
      }
    }
  } catch {
    // Start fresh if local receipt cache is unreadable
  }
  return map;
}

function persistReceipts(map: Map<Hex, QSealReceipt>): void {
  try {
    fs.mkdirSync(path.dirname(RECEIPTS_FILE), { recursive: true });
    const list = Array.from(map.values()).slice(-50);
    fs.writeFileSync(RECEIPTS_FILE, JSON.stringify(list, null, 2));
  } catch {
    // Non-fatal persistence failure
  }
}

async function main() {
  const config = loadGatewayConfig();
  const chain = makeAevumChain(config.rpcUrl, config.chainId);

  const publicClient = createPublicClient({
    chain,
    transport: http(config.rpcUrl),
  });

  const providerAccount = privateKeyToAccount(config.providerPrivateKey);
  const providerWallet = createWalletClient({
    account: providerAccount,
    chain,
    transport: http(config.rpcUrl),
  });

  const agentAccount = config.agentPrivateKey ? privateKeyToAccount(config.agentPrivateKey) : null;
  const agentWallet = agentAccount
    ? createWalletClient({
        account: agentAccount,
        chain,
        transport: http(config.rpcUrl),
      })
    : null;

  const pqKeyPair = generateMlDsa65KeyPair(config.providerPqSeed);

  // Ensure provider ML-DSA-65 public key hash is registered on-chain
  let providerKeyVersion = 1;
  try {
    const onChainProvider = await publicClient.readContract({
      address: config.contractAddress,
      abi: QSEAL402_ABI,
      functionName: "getProvider",
      args: [providerAccount.address],
    });

    if (!onChainProvider.active) {
      console.log(`[QSeal402] Registering provider ${providerAccount.address} with ML-DSA-65 pubKeyHash ${pqKeyPair.pubKeyHash}...`);
      const regHash = await providerWallet.writeContract({
        address: config.contractAddress,
        abi: QSEAL402_ABI,
        functionName: "registerProvider",
        args: [pqKeyPair.pubKeyHash, `${config.gatewayPublicUrl}/api/v1/info`],
      });
      await publicClient.waitForTransactionReceipt({ hash: regHash });
      const refreshed = await publicClient.readContract({
        address: config.contractAddress,
        abi: QSEAL402_ABI,
        functionName: "getProvider",
        args: [providerAccount.address],
      });
      providerKeyVersion = Number(refreshed.keyVersion);
      console.log(`[QSeal402] Provider registered (version ${providerKeyVersion}, tx ${regHash})`);
    } else if (onChainProvider.mlDsaPubKeyHash.toLowerCase() !== pqKeyPair.pubKeyHash.toLowerCase()) {
      console.log(`[QSeal402] Rotating provider ML-DSA-65 key to match PROVIDER_PQ_SEED...`);
      const rotHash = await providerWallet.writeContract({
        address: config.contractAddress,
        abi: QSEAL402_ABI,
        functionName: "rotateProviderKey",
        args: [pqKeyPair.pubKeyHash],
      });
      await publicClient.waitForTransactionReceipt({ hash: rotHash });
      providerKeyVersion = Number(onChainProvider.keyVersion) + 1;
      console.log(`[QSeal402] Provider key rotated (version ${providerKeyVersion}, tx ${rotHash})`);
    } else {
      providerKeyVersion = Number(onChainProvider.keyVersion);
      console.log(`[QSeal402] Provider already active on-chain (version ${providerKeyVersion})`);
    }
  } catch (err) {
    console.warn("[QSeal402] Warning: could not verify/register provider on startup:", err instanceof Error ? err.message : err);
  }

  const pendingQuotes = new Map<Hex, PendingQuoteEntry>();
  const receipts = loadPersistedReceipts();

  const app = express();
  app.use(
    cors({
      origin: "*",
      exposedHeaders: [
        "X-QSeal-Protocol",
        "X-QSeal-Invoice-Id",
        "X-QSeal-Amount",
        "X-QSeal-Payee",
        "X-QSeal-PQ-Algorithm",
        "X-QSeal-Receipt-Hash",
        "X-QSeal-Anchor-Tx",
      ],
    }),
  );
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (_req, res) => {
    res.json({ ok: true, protocol: QSEAL_PROTOCOL_VERSION, chainId: config.chainId });
  });

  app.get("/api/v1/info", async (_req, res) => {
    try {
      const [blockNumber, totalInvoicesPaid, totalReceiptsAnchored, totalVolumeSettled, providerTusd8, agentTusd8] =
        await Promise.all([
          publicClient.getBlockNumber(),
          publicClient.readContract({
            address: config.contractAddress,
            abi: QSEAL402_ABI,
            functionName: "totalInvoicesPaid",
          }),
          publicClient.readContract({
            address: config.contractAddress,
            abi: QSEAL402_ABI,
            functionName: "totalReceiptsAnchored",
          }),
          publicClient.readContract({
            address: config.contractAddress,
            abi: QSEAL402_ABI,
            functionName: "totalVolumeSettled",
          }),
          publicClient
            .readContract({
              address: config.tusd8Address,
              abi: ERC20_ABI,
              functionName: "balanceOf",
              args: [providerAccount.address],
            })
            .catch(() => 0n),
          agentAccount
            ? publicClient
                .readContract({
                  address: config.tusd8Address,
                  abi: ERC20_ABI,
                  functionName: "balanceOf",
                  args: [agentAccount.address],
                })
                .catch(() => 0n)
            : Promise.resolve(0n),
        ]);

      res.json({
        protocol: QSEAL_PROTOCOL_VERSION,
        algorithm: ML_DSA_65_ALGORITHM,
        mlDsaSizes: ML_DSA_65_SIZES,
        network: {
          chainId: config.chainId,
          name: chain.name,
          rpcUrl: config.rpcUrl,
          explorerUrl: config.explorerUrl,
          latestBlock: blockNumber.toString(),
          tusd8Address: config.tusd8Address,
          contractAddress: config.contractAddress,
        },
        provider: {
          address: providerAccount.address,
          keyVersion: providerKeyVersion,
          pubKeyHash: pqKeyPair.pubKeyHash,
          publicKey: pqKeyPair.publicKeyHex,
          tusd8Balance: providerTusd8.toString(),
          tusd8BalanceFormatted: baseUnitsToDecimalString(providerTusd8, 6),
        },
        demoAgent: agentAccount
          ? {
              enabled: true,
              address: agentAccount.address,
              tusd8Balance: agentTusd8.toString(),
              tusd8BalanceFormatted: baseUnitsToDecimalString(agentTusd8, 6),
            }
          : { enabled: false },
        metrics: {
          totalInvoicesPaid: totalInvoicesPaid.toString(),
          totalReceiptsAnchored: totalReceiptsAnchored.toString(),
          totalVolumeSettled: totalVolumeSettled.toString(),
        },
        endpoints: PAID_ENDPOINTS,
      });
    } catch (err) {
      res.status(500).json({
        error: "Failed to read live chain state",
        details: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get("/api/v1/receipts", (_req, res) => {
    const list = Array.from(receipts.values()).sort((a, b) => b.issuedAt - a.issuedAt);
    res.json({ count: list.length, receipts: list });
  });

  app.get("/api/v1/receipts/:invoiceId", (req, res) => {
    const key = req.params.invoiceId.toLowerCase() as Hex;
    const found = receipts.get(key);
    if (!found) {
      res.status(404).json({ error: "Receipt not found for invoiceId" });
      return;
    }
    res.json({ receipt: found });
  });

  // Core HTTP 402 Paid API Handler
  const handlePaidRequest: express.RequestHandler = async (req, res) => {
    const spec = findEndpointByPath(req.path);
    if (!spec) {
      res.status(404).json({ error: "Unknown paid endpoint" });
      return;
    }

    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
    const requestHash = hashCanonicalPayload({ endpoint: spec.path, body });
    const paymentHeader = parsePaymentHeader(req.header("X-QSeal-Payment"));

    // Step 1: No payment header -> Issue HTTP 402 Payment Required with ML-DSA-65 signed quote
    if (!paymentHeader) {
      const nonceBytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(nonceBytes);
      const nonceHex = Array.from(nonceBytes, (b) => b.toString(16).padStart(2, "0")).join("");
      const invoiceId = keccak256(stringToBytes(`${spec.path}:${requestHash}:${Date.now()}:${nonceHex}`));
      const expiresAt = Math.floor(Date.now() / 1000) + 300;

      const quote = createSignedQuote(
        {
          version: QSEAL_PROTOCOL_VERSION,
          algorithm: ML_DSA_65_ALGORITHM,
          chainId: config.chainId,
          contractAddress: config.contractAddress,
          tokenAddress: config.tusd8Address,
          tokenSymbol: "tUSD8",
          tokenDecimals: 6,
          invoiceId,
          endpoint: spec.path,
          requestHash,
          payee: providerAccount.address,
          amount: spec.priceBaseUnits,
          expiresAt,
          providerKeyVersion,
          providerPubKeyHash: pqKeyPair.pubKeyHash,
        },
        pqKeyPair,
      );

      pendingQuotes.set(invoiceId.toLowerCase() as Hex, {
        quote,
        endpointId: spec.id,
        requestHash,
      });

      res
        .status(402)
        .set({
          "X-QSeal-Protocol": QSEAL_PROTOCOL_VERSION,
          "X-QSeal-Invoice-Id": invoiceId,
          "X-QSeal-Amount": spec.priceBaseUnits,
          "X-QSeal-Payee": providerAccount.address,
          "X-QSeal-PQ-Algorithm": ML_DSA_65_ALGORITHM,
        })
        .json({
          error: "Payment Required",
          message: `Settle ${spec.priceDisplay} via QSeal402.payInvoice() on Chain ${config.chainId} and retry with X-QSeal-Payment: <invoiceId>:<txHash>.`,
          quote,
        });
      return;
    }

    // Step 2: Payment proof supplied -> Verify on-chain settlement, serve payload, sign ML-DSA-65 receipt & anchor on-chain
    const normalizedInvoiceId = paymentHeader.invoiceId.toLowerCase() as Hex;

    // Idempotent replay: if already anchored for the exact same requestHash, return existing receipt
    const existing = receipts.get(normalizedInvoiceId);
    if (existing) {
      if (existing.requestHash.toLowerCase() !== requestHash.toLowerCase()) {
        res.status(409).json({ error: "Invoice ID already consumed for a different request payload" });
        return;
      }
      res
        .status(200)
        .set({
          "X-QSeal-Protocol": QSEAL_PROTOCOL_VERSION,
          "X-QSeal-Invoice-Id": existing.invoiceId,
          "X-QSeal-Receipt-Hash": existing.receiptHash,
          "X-QSeal-Anchor-Tx": existing.anchorTxHash ?? "",
          "X-QSeal-PQ-Algorithm": ML_DSA_65_ALGORITHM,
        })
        .json({ data: existing.responsePayload, receipt: existing });
      return;
    }

    try {
      const payment = await publicClient.readContract({
        address: config.contractAddress,
        abi: QSEAL402_ABI,
        functionName: "getPayment",
        args: [paymentHeader.invoiceId],
      });

      if (payment.paidAt === 0n) {
        res.status(402).json({
          error: "Payment Not Confirmed On-Chain",
          message: `No settled payment found on QSeal402 for invoiceId ${paymentHeader.invoiceId}.`,
        });
        return;
      }

      if (payment.payee.toLowerCase() !== providerAccount.address.toLowerCase()) {
        res.status(403).json({ error: "Payment payee does not match this gateway provider" });
        return;
      }

      if (payment.amount < BigInt(spec.priceBaseUnits)) {
        res.status(402).json({
          error: "Insufficient Payment Amount",
          expected: spec.priceBaseUnits,
          actual: payment.amount.toString(),
        });
        return;
      }

      if (payment.requestHash.toLowerCase() !== requestHash.toLowerCase()) {
        res.status(400).json({
          error: "Request Payload Hash Mismatch",
          expected: payment.requestHash,
          actual: requestHash,
        });
        return;
      }

      // Execute the paid service
      const responseData = await executePaidEndpoint(spec.id, body, {
        publicClient,
        chainId: config.chainId,
        contractAddress: config.contractAddress,
        tusd8Address: config.tusd8Address,
      });

      const responseHash = hashCanonicalPayload(responseData);
      const issuedAt = Math.floor(Date.now() / 1000);

      const receipt = createSignedReceipt(
        {
          version: QSEAL_PROTOCOL_VERSION,
          algorithm: ML_DSA_65_ALGORITHM,
          chainId: config.chainId,
          contractAddress: config.contractAddress,
          tokenAddress: config.tusd8Address,
          tokenSymbol: "tUSD8",
          invoiceId: paymentHeader.invoiceId,
          txHash: paymentHeader.txHash,
          endpoint: spec.path,
          payer: payment.payer,
          payee: payment.payee,
          amount: payment.amount.toString(),
          requestHash: payment.requestHash,
          responseHash,
          paidAt: Number(payment.paidAt),
          issuedAt,
          providerKeyVersion: Number(payment.providerKeyVersion),
          providerPubKeyHash: payment.providerKeyHash,
        },
        pqKeyPair,
        responseData,
        null,
      );

      // Anchor receipt commitment on-chain via provider wallet
      const anchorTxHash = await providerWallet.writeContract({
        address: config.contractAddress,
        abi: QSEAL402_ABI,
        functionName: "anchorReceipt",
        args: [paymentHeader.invoiceId, receipt.receiptHash, receipt.responseHash, receipt.signatureHash],
      });
      await publicClient.waitForTransactionReceipt({ hash: anchorTxHash });

      receipt.anchorTxHash = anchorTxHash;
      receipts.set(normalizedInvoiceId, receipt);
      pendingQuotes.delete(normalizedInvoiceId);
      persistReceipts(receipts);

      res
        .status(200)
        .set({
          "X-QSeal-Protocol": QSEAL_PROTOCOL_VERSION,
          "X-QSeal-Invoice-Id": receipt.invoiceId,
          "X-QSeal-Receipt-Hash": receipt.receiptHash,
          "X-QSeal-Anchor-Tx": anchorTxHash,
          "X-QSeal-PQ-Algorithm": ML_DSA_65_ALGORITHM,
        })
        .json({ data: responseData, receipt });
    } catch (err) {
      res.status(500).json({
        error: "Failed to verify payment or anchor post-quantum receipt",
        details: err instanceof Error ? err.message : String(err),
      });
    }
  };

  for (const ep of PAID_ENDPOINTS) {
    app.post(ep.path, handlePaidRequest);
  }

  // Autonomous Demo Agent Runner — executes the real HTTP 402 flow over HTTP + live EVM transactions
  app.post("/api/v1/demo/run-agent", async (req, res) => {
    if (!agentAccount || !agentWallet) {
      res.status(400).json({
        error: "Autonomous demo agent wallet not configured",
        message: "Set AGENT_PRIVATE_KEY in project/.env or connect MetaMask in Wallet Mode.",
      });
      return;
    }

    const endpointPath =
      typeof req.body?.endpoint === "string" ? req.body.endpoint : "/api/v1/market-oracle";
    const spec = findEndpointByPath(endpointPath);
    if (!spec) {
      res.status(400).json({ error: `Unknown endpoint: ${endpointPath}` });
      return;
    }

    const payload =
      req.body?.payload && typeof req.body.payload === "object"
        ? (req.body.payload as Record<string, unknown>)
        : spec.sampleBody;

    const steps: Array<Record<string, unknown>> = [];
    const baseUrl = `http://127.0.0.1:${config.port}`;

    try {
      // 1. Initial unpaid HTTP request -> expect HTTP 402
      const t1 = performance.now();
      const firstResp = await fetch(`${baseUrl}${spec.path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const firstBody = (await firstResp.json()) as { quote?: QSealQuote; error?: string };
      if (firstResp.status !== 402 || !firstBody.quote) {
        throw new Error(`Expected HTTP 402 with quote, got ${firstResp.status}`);
      }
      const quote = firstBody.quote;
      steps.push({
        id: "challenge",
        title: "HTTP 402 Payment Required",
        status: "ok",
        durationMs: Number((performance.now() - t1).toFixed(1)),
        summary: `Received ML-DSA-65 signed invoice for ${spec.priceDisplay} (${quote.invoiceId.slice(0, 14)}...).`,
        meta: {
          httpStatus: 402,
          invoiceId: quote.invoiceId,
          amount: quote.amount,
          payee: quote.payee,
          expiresAt: quote.expiresAt,
          quoteSignDurationMs: quote.quoteSignDurationMs,
        },
      });

      // 2. Verify ML-DSA-65 quote signature + on-chain Confirmation of Payee
      const t2 = performance.now();
      const quoteCheck = verifySignedQuote(quote);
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
        throw new Error(
          `Confirmation of Payee failed: quoteValid=${quoteCheck.valid}, onChainKeyMatch=${copMatch}`,
        );
      }
      steps.push({
        id: "cop-verify",
        title: "ML-DSA-65 Quote & Confirmation of Payee",
        status: "ok",
        durationMs: Number((performance.now() - t2).toFixed(1)),
        summary: `Verified 3,309 B lattice signature (${quoteCheck.durationMs.toFixed(1)} ms) and matched on-chain provider key v${onChainProvider.keyVersion}.`,
        meta: {
          mlDsaVerifyMs: Number(quoteCheck.durationMs.toFixed(2)),
          providerKeyHash: quote.providerPubKeyHash,
          onChainKeyVersion: Number(onChainProvider.keyVersion),
          confirmationOfPayee: true,
        },
      });

      // 3. Approve tUSD8 (if needed) & settle atomically via QSeal402.payInvoice
      const t3 = performance.now();
      const amountBigInt = BigInt(quote.amount);
      const allowance = await publicClient.readContract({
        address: quote.tokenAddress,
        abi: ERC20_ABI,
        functionName: "allowance",
        args: [agentAccount.address, quote.contractAddress],
      });

      let approveTxHash: Hex | null = null;
      if (allowance < amountBigInt) {
        approveTxHash = await agentWallet.writeContract({
          address: quote.tokenAddress,
          abi: ERC20_ABI,
          functionName: "approve",
          args: [quote.contractAddress, amountBigInt * 1000n],
        });
        await publicClient.waitForTransactionReceipt({ hash: approveTxHash });
      }

      const payTxHash = await agentWallet.writeContract({
        address: quote.contractAddress,
        abi: QSEAL402_ABI,
        functionName: "payInvoice",
        args: [
          quote.invoiceId,
          quote.payee,
          amountBigInt,
          quote.requestHash,
          quote.providerPubKeyHash,
          BigInt(quote.expiresAt),
        ],
      });
      const payReceipt = await publicClient.waitForTransactionReceipt({ hash: payTxHash });
      steps.push({
        id: "settle",
        title: "On-Chain tUSD8 Settlement",
        status: "ok",
        durationMs: Number((performance.now() - t3).toFixed(1)),
        summary: `Settled ${spec.priceDisplay} non-custodially on block #${payReceipt.blockNumber}.`,
        meta: {
          payer: agentAccount.address,
          approveTxHash,
          txHash: payTxHash,
          blockNumber: payReceipt.blockNumber.toString(),
          gasUsed: payReceipt.gasUsed.toString(),
        },
      });

      // 4. Retry paid HTTP request with X-QSeal-Payment -> HTTP 200 + Anchored ML-DSA-65 Receipt
      const t4 = performance.now();
      const secondResp = await fetch(`${baseUrl}${spec.path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-QSeal-Payment": formatPaymentHeader(quote.invoiceId, payTxHash),
        },
        body: JSON.stringify(payload),
      });
      const secondBody = (await secondResp.json()) as {
        data?: Record<string, unknown>;
        receipt?: QSealReceipt;
        error?: string;
      };
      if (secondResp.status !== 200 || !secondBody.receipt || !secondBody.data) {
        throw new Error(`Expected HTTP 200 with receipt, got ${secondResp.status}: ${secondBody.error ?? ""}`);
      }
      const receipt = secondBody.receipt;
      steps.push({
        id: "deliver-anchor",
        title: "HTTP 200 Delivery & On-Chain Receipt Anchor",
        status: "ok",
        durationMs: Number((performance.now() - t4).toFixed(1)),
        summary: `API delivered response and anchored ML-DSA-65 receipt hash on-chain.`,
        meta: {
          httpStatus: 200,
          receiptHash: receipt.receiptHash,
          responseHash: receipt.responseHash,
          anchorTxHash: receipt.anchorTxHash,
        },
      });

      // 5. Independent Client-Side ML-DSA-65 + On-Chain 4-way Audit
      const t5 = performance.now();
      const localCheck = verifySignedReceiptLocally(receipt);
      const [paid, keyMatches, receiptAnchored, receiptMatches] = await publicClient.readContract({
        address: receipt.contractAddress,
        abi: QSEAL402_ABI,
        functionName: "verifyReceiptAnchor",
        args: [receipt.invoiceId, receipt.receiptHash, receipt.providerPubKeyHash],
      });

      const fullyVerified =
        localCheck.valid && paid && keyMatches && receiptAnchored && receiptMatches;

      steps.push({
        id: "audit",
        title: "Independent ML-DSA-65 + On-Chain Audit",
        status: fullyVerified ? "ok" : "error",
        durationMs: Number((performance.now() - t5).toFixed(1)),
        summary: fullyVerified
          ? `All 5 ML-DSA-65 cryptographic checks and 4 on-chain anchor checks passed.`
          : `Verification failed.`,
        meta: {
          localCheck,
          onChainCheck: { paid, keyMatches, receiptAnchored, receiptMatches },
        },
      });

      res.json({
        ok: fullyVerified,
        quote,
        data: secondBody.data,
        receipt,
        steps,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        steps,
      });
    }
  });

  app.listen(config.port, () => {
    console.log(`\n=============================================================`);
    console.log(`  QSeal 402 Post-Quantum x402 Gateway`);
    console.log(`=============================================================`);
    console.log(`  Gateway URL  : http://127.0.0.1:${config.port}`);
    console.log(`  Chain        : ${chain.name} (Chain ID ${config.chainId})`);
    console.log(`  Contract     : ${config.contractAddress}`);
    console.log(`  tUSD8 Token  : ${config.tusd8Address}`);
    console.log(`  Provider EVM : ${providerAccount.address}`);
    console.log(`  PQ Key Hash  : ${pqKeyPair.pubKeyHash}`);
    console.log(`  Demo Agent   : ${agentAccount ? agentAccount.address : "(disabled — Wallet Mode only)"}`);
    console.log(`=============================================================\n`);
  });
}

main().catch((err) => {
  console.error("[QSeal402 Gateway Fatal Error]:", err);
  process.exit(1);
});

import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  ERC20_ABI,
  formatPaymentHeader,
  formatTusd8,
  makeAevumChain,
  QSEAL402_ABI,
  verifySignedQuote,
  verifySignedReceiptLocally,
  type QSealQuote,
  type QSealReceipt,
} from "@qseal/core";
import { loadGatewayConfig } from "./config.js";

async function runAgentCli() {
  const config = loadGatewayConfig();
  if (!config.agentPrivateKey) {
    throw new Error("Set AGENT_PRIVATE_KEY in project/.env to run the CLI agent demo.");
  }

  const endpoint = process.argv[2] || "/api/v1/market-oracle";
  const payload =
    endpoint === "/api/v1/risk-screen"
      ? { address: process.argv[3] || config.tusd8Address }
      : endpoint === "/api/v1/research-brief"
        ? { topic: process.argv[3] || "QDay Aevum post-quantum x402 settlement" }
        : { pair: process.argv[3] || "QDAY/USD", venue: "aevum-spot" };

  const chain = makeAevumChain(config.rpcUrl, config.chainId);
  const publicClient = createPublicClient({ chain, transport: http(config.rpcUrl) });
  const agentAccount = privateKeyToAccount(config.agentPrivateKey);
  const agentWallet = createWalletClient({
    account: agentAccount,
    chain,
    transport: http(config.rpcUrl),
  });

  const targetUrl = `${config.gatewayPublicUrl}${endpoint}`;
  console.log(`\n[Agent] Wallet: ${agentAccount.address}`);
  console.log(`[Agent] Step 1 -> POST ${targetUrl}`);
  console.log(`[Agent] Payload: ${JSON.stringify(payload)}`);

  const resp1 = await fetch(targetUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (resp1.status !== 402) {
    throw new Error(`Expected HTTP 402, received HTTP ${resp1.status}`);
  }

  const { quote } = (await resp1.json()) as { quote: QSealQuote };
  console.log(`[Agent] <- HTTP 402 Payment Required`);
  console.log(`        Invoice ID : ${quote.invoiceId}`);
  console.log(`        Amount     : ${formatTusd8(quote.amount).display}`);
  console.log(`        Payee      : ${quote.payee}`);

  // Step 2: Verify ML-DSA-65 quote signature + on-chain Confirmation of Payee
  const quoteCheck = verifySignedQuote(quote);
  const onChainProvider = await publicClient.readContract({
    address: quote.contractAddress,
    abi: QSEAL402_ABI,
    functionName: "getProvider",
    args: [quote.payee],
  });

  const copVerified =
    quoteCheck.valid &&
    onChainProvider.active &&
    onChainProvider.mlDsaPubKeyHash.toLowerCase() === quote.providerPubKeyHash.toLowerCase();

  console.log(
    `[Agent] Step 2 -> ML-DSA-65 Quote Verify: ${quoteCheck.signatureValid ? "VALID" : "INVALID"} (${quoteCheck.durationMs.toFixed(1)} ms)`,
  );
  console.log(
    `[Agent]        -> On-Chain Confirmation of Payee: ${copVerified ? "MATCHED" : "MISMATCH"} (key v${onChainProvider.keyVersion})`,
  );
  if (!copVerified) {
    throw new Error("Aborting payment: post-quantum Confirmation of Payee failed!");
  }

  // Step 3: Approve tUSD8 & payInvoice
  const amount = BigInt(quote.amount);
  const allowance = await publicClient.readContract({
    address: quote.tokenAddress,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [agentAccount.address, quote.contractAddress],
  });

  if (allowance < amount) {
    console.log(`[Agent] Step 3a -> Approving tUSD8 allowance on ${quote.tokenAddress}...`);
    const approveTx = await agentWallet.writeContract({
      address: quote.tokenAddress,
      abi: ERC20_ABI,
      functionName: "approve",
      args: [quote.contractAddress, amount * 1000n],
    });
    await publicClient.waitForTransactionReceipt({ hash: approveTx });
    console.log(`        Approved tx: ${approveTx}`);
  }

  console.log(`[Agent] Step 3b -> Settling invoice on QSeal402 (${quote.contractAddress})...`);
  const payTx: Hex = await agentWallet.writeContract({
    address: quote.contractAddress,
    abi: QSEAL402_ABI,
    functionName: "payInvoice",
    args: [
      quote.invoiceId,
      quote.payee,
      amount,
      quote.requestHash,
      quote.providerPubKeyHash,
      BigInt(quote.expiresAt),
    ],
  });
  const payReceipt = await publicClient.waitForTransactionReceipt({ hash: payTx });
  console.log(`        Settled in block #${payReceipt.blockNumber} (tx: ${payTx})`);

  // Step 4: Retry with X-QSeal-Payment header
  console.log(`[Agent] Step 4 -> Retrying POST ${targetUrl} with X-QSeal-Payment header...`);
  const resp2 = await fetch(targetUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-QSeal-Payment": formatPaymentHeader(quote.invoiceId, payTx),
    },
    body: JSON.stringify(payload),
  });

  if (resp2.status !== 200) {
    throw new Error(`Expected HTTP 200 after settlement, got ${resp2.status}: ${await resp2.text()}`);
  }

  const { data, receipt } = (await resp2.json()) as {
    data: Record<string, unknown>;
    receipt: QSealReceipt;
  };
  console.log(`[Agent] <- HTTP 200 OK`);
  console.log(`        Anchor Tx  : ${receipt.anchorTxHash}`);
  console.log(`        API Output : ${JSON.stringify(data)}`);

  // Step 5: Independent ML-DSA-65 + On-Chain Anchor Audit
  const localCheck = verifySignedReceiptLocally(receipt);
  const [paid, keyMatches, receiptAnchored, receiptMatches] = await publicClient.readContract({
    address: receipt.contractAddress,
    abi: QSEAL402_ABI,
    functionName: "verifyReceiptAnchor",
    args: [receipt.invoiceId, receipt.receiptHash, receipt.providerPubKeyHash],
  });

  console.log(`\n[Audit] Independent Post-Quantum Receipt Verification`);
  console.log(`        Algorithm           : ${receipt.algorithm}`);
  console.log(`        ML-DSA-65 Signature : ${localCheck.checks.mlDsaSignatureValid ? "PASS" : "FAIL"} (${localCheck.signatureBytes} B, ${localCheck.durationMs.toFixed(1)} ms)`);
  console.log(`        PubKey Hash Match   : ${localCheck.checks.pubKeyHashMatches ? "PASS" : "FAIL"}`);
  console.log(`        Response Hash Match : ${localCheck.checks.responseHashMatches ? "PASS" : "FAIL"}`);
  console.log(`        On-Chain Paid       : ${paid ? "PASS" : "FAIL"}`);
  console.log(`        On-Chain Key Match  : ${keyMatches ? "PASS" : "FAIL"}`);
  console.log(`        On-Chain Anchored   : ${receiptAnchored ? "PASS" : "FAIL"}`);
  console.log(`        On-Chain Hash Match : ${receiptMatches ? "PASS" : "FAIL"}`);

  if (!localCheck.valid || !paid || !keyMatches || !receiptAnchored || !receiptMatches) {
    process.exit(1);
  }
  console.log(`\n[Done] Post-quantum x402 call settled and cryptographically verified.\n`);
}

runAgentCli().catch((err) => {
  console.error("[Agent Error]:", err instanceof Error ? err.message : err);
  process.exit(1);
});

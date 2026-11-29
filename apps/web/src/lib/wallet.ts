import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  type Address,
  type Hex,
} from "viem";
import { ERC20_ABI, makeAevumChain, QSEAL402_ABI, type QSealQuote } from "@qseal/core";

interface EthereumProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

function getEthereum(): EthereumProvider {
  if (typeof window === "undefined") {
    throw new Error("Browser wallet is only available in the browser.");
  }
  const eth = (window as unknown as { ethereum?: EthereumProvider }).ethereum;
  if (!eth) {
    throw new Error("No EVM wallet detected. Install MetaMask or use Autonomous Agent Mode.");
  }
  return eth;
}

export async function connectBrowserWallet(chainId: number, rpcUrl: string, explorerUrl: string): Promise<Address> {
  const eth = getEthereum();
  const accounts = (await eth.request({ method: "eth_requestAccounts" })) as Address[];
  if (!accounts || accounts.length === 0) {
    throw new Error("Wallet returned no accounts.");
  }

  const targetHexChainId = `0x${chainId.toString(16)}`;
  try {
    await eth.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: targetHexChainId }],
    });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: targetHexChainId,
            chainName: chainId === 44005 ? "QDay Aevum Testnet" : `QSeal Local Chain (${chainId})`,
            rpcUrls: [rpcUrl],
            nativeCurrency: {
              name: chainId === 44005 ? "QDay Testnet" : "Ether",
              symbol: chainId === 44005 ? "tQDAY" : "ETH",
              decimals: 18,
            },
            ...(explorerUrl ? { blockExplorerUrls: [explorerUrl] } : {}),
          },
        ],
      });
    } else {
      throw err;
    }
  }

  return accounts[0];
}

export async function settleQuoteWithBrowserWallet(params: {
  account: Address;
  quote: QSealQuote;
  rpcUrl: string;
}): Promise<{ approveTxHash: Hex | null; payTxHash: Hex; blockNumber: string }> {
  const eth = getEthereum();
  const chain = makeAevumChain(params.rpcUrl, params.quote.chainId);

  const publicClient = createPublicClient({
    chain,
    transport: http(params.rpcUrl),
  });

  const walletClient = createWalletClient({
    account: params.account,
    chain,
    transport: custom(eth),
  });

  const amount = BigInt(params.quote.amount);
  const allowance = await publicClient.readContract({
    address: params.quote.tokenAddress,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [params.account, params.quote.contractAddress],
  });

  let approveTxHash: Hex | null = null;
  if (allowance < amount) {
    approveTxHash = await walletClient.writeContract({
      address: params.quote.tokenAddress,
      abi: ERC20_ABI,
      functionName: "approve",
      args: [params.quote.contractAddress, amount * 100n],
    });
    await publicClient.waitForTransactionReceipt({ hash: approveTxHash });
  }

  const payTxHash = await walletClient.writeContract({
    address: params.quote.contractAddress,
    abi: QSEAL402_ABI,
    functionName: "payInvoice",
    args: [
      params.quote.invoiceId,
      params.quote.payee,
      amount,
      params.quote.requestHash,
      params.quote.providerPubKeyHash,
      BigInt(params.quote.expiresAt),
    ],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: payTxHash });

  return {
    approveTxHash,
    payTxHash,
    blockNumber: receipt.blockNumber.toString(),
  };
}

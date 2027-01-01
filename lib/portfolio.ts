import "server-only";

import { createPublicClient, erc20Abi, http, type Address } from "viem";
import { CHAIN_LIST, type AppChain } from "./chains";
import { formatAmount } from "./format";
import type { ChainPortfolio, PortfolioResponse, TokenBalance } from "./types";

/**
 * Balances are read on the server so the browser never depends on a public RPC
 * that may reject cross-origin calls, and so the RPC choice stays in one place.
 */
export async function fetchPortfolio(address: Address): Promise<PortfolioResponse> {
  const chains = await Promise.all(
    CHAIN_LIST.map((chain) => fetchChainPortfolio(chain, address)),
  );
  return { address, chains, fetchedAt: new Date().toISOString() };
}

async function fetchChainPortfolio(
  config: AppChain,
  address: Address,
): Promise<ChainPortfolio> {
  const base: Omit<ChainPortfolio, "native" | "tokens"> = {
    key: config.key,
    chainId: config.chainId,
    name: config.name,
    explorerUrl: config.explorerUrl,
  };

  const client = createPublicClient({
    chain: config.chain,
    transport: http(config.rpcUrl, { timeout: 12_000, retryCount: 1 }),
  });

  let nativeRaw: bigint;
  try {
    nativeRaw = await client.getBalance({ address });
  } catch {
    return {
      ...base,
      error: "Could not reach this chain's RPC.",
      native: {
        address: null,
        symbol: config.nativeCurrency.symbol,
        name: "Native gas token",
        decimals: config.nativeCurrency.decimals,
        raw: "0",
        formatted: "0",
        error: "Unavailable",
      },
      tokens: [],
    };
  }

  const native: TokenBalance = {
    address: null,
    symbol: config.nativeCurrency.symbol,
    name: "Native gas token",
    decimals: config.nativeCurrency.decimals,
    raw: nativeRaw.toString(),
    formatted: formatAmount(nativeRaw, config.nativeCurrency.decimals),
  };

  const tokens: TokenBalance[] = await Promise.all(
    config.tokens.map(async (token) => {
      try {
        const balance = await client.readContract({
          address: token.address,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [address],
        });
        return {
          address: token.address,
          symbol: token.symbol,
          name: token.name,
          decimals: token.decimals,
          raw: balance.toString(),
          formatted: formatAmount(balance, token.decimals),
        };
      } catch {
        return {
          address: token.address,
          symbol: token.symbol,
          name: token.name,
          decimals: token.decimals,
          raw: "0",
          formatted: "—",
          error: "Unavailable",
        };
      }
    }),
  );

  return { ...base, native, tokens };
}

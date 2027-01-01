import type { Address } from "viem";
import type { ChainKey } from "./chains";

export type TokenBalance = {
  /** null for the chain's native gas token. */
  address: Address | null;
  symbol: string;
  name: string;
  decimals: number;
  /** Raw integer balance as a decimal string (JSON-safe bigint). */
  raw: string;
  formatted: string;
  /** Set when the read failed, so the UI can say "unavailable" instead of "0". */
  error?: string;
};

export type ChainPortfolio = {
  key: ChainKey;
  chainId: number;
  name: string;
  explorerUrl: string;
  native: TokenBalance;
  tokens: TokenBalance[];
  error?: string;
};

export type PortfolioResponse = {
  address: Address;
  chains: ChainPortfolio[];
  fetchedAt: string;
};

export type HistoryItem = {
  hash: string;
  from: string;
  to: string | null;
  direction: "in" | "out" | "self";
  kind: "native" | "token";
  assetSymbol: string;
  valueFormatted: string;
  status: "success" | "failed" | "pending";
  /** Unix milliseconds. */
  timestamp: number;
  method: string | null;
  feeFormatted: string | null;
  toIsContract: boolean;
};

export type HistoryResponse = {
  items: HistoryItem[];
  error?: string;
};

export type HyperliquidPosition = {
  coin: string;
  side: "long" | "short";
  /** Absolute size in the coin's units. */
  size: string;
  entryPrice: string;
  positionValue: string;
  unrealizedPnl: string;
  inProfit: boolean;
  /** e.g. "10x cross". */
  leverage: string;
  liquidationPrice: string | null;
};

export type HyperliquidSpot = {
  coin: string;
  total: string;
  /** Total minus the amount locked by open orders. */
  available: string;
};

export type HyperliquidAccount = {
  address: Address;
  /** False when Hyperliquid has never seen this address. */
  exists: boolean;
  role: string;
  accountValue: string;
  withdrawable: string;
  marginUsed: string;
  positions: HyperliquidPosition[];
  spot: HyperliquidSpot[];
  fetchedAt: string;
};

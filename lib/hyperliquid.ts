import "server-only";

import type { Address } from "viem";
import type {
  HyperliquidAccount,
  HyperliquidPosition,
  HyperliquidSpot,
} from "./types";

/**
 * Hyperliquid is its own chain: perp positions and spot balances live in its
 * ledger, not on an EVM chain, so there is no contract to read. The public
 * info endpoint answers with plain JSON.
 *
 * This module only reads. There is no order, deposit or withdrawal code and
 * nothing here is ever signed — the card is a viewer, not a trading client.
 */
const INFO_URL = "https://api.hyperliquid.xyz/info";
const TIMEOUT_MS = 12_000;

type InfoBody = { type: string; user?: Address };

async function info<T>(body: InfoBody): Promise<T> {
  const response = await fetch(INFO_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Hyperliquid info returned ${response.status}`);
  }
  return (await response.json()) as T;
}

type ClearinghouseState = {
  marginSummary?: { accountValue?: string; totalMarginUsed?: string };
  withdrawable?: string;
  assetPositions?: {
    position: {
      coin: string;
      szi: string;
      entryPx: string | null;
      positionValue: string;
      unrealizedPnl: string;
      liquidationPx: string | null;
      leverage: { type: string; value: number };
    };
  }[];
};

type SpotState = {
  balances?: { coin: string; hold: string; total: string }[];
};

type UserRole = { role: string };

/** Trim a decimal string to at most `digits` places, without trailing zeros. */
function plain(value: string | number | null | undefined, digits = 6): string {
  if (value === null || value === undefined || value === "") return "0";
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount === 0) return "0";
  const fixed = amount.toFixed(digits);
  return fixed.includes(".") ? fixed.replace(/0+$/, "").replace(/\.$/, "") : fixed;
}

export async function fetchHyperliquidAccount(
  address: Address,
): Promise<HyperliquidAccount> {
  const [state, spotState, userRole] = await Promise.all([
    info<ClearinghouseState>({ type: "clearinghouseState", user: address }),
    info<SpotState>({ type: "spotClearinghouseState", user: address }).catch(
      () => ({}) as SpotState,
    ),
    info<UserRole>({ type: "userRole", user: address }).catch(
      () => ({ role: "unknown" }) as UserRole,
    ),
  ]);

  const positions: HyperliquidPosition[] = (state.assetPositions ?? [])
    .map(({ position }) => position)
    .filter((position) => Number(position.szi) !== 0)
    .map((position) => ({
      coin: position.coin,
      side: Number(position.szi) < 0 ? "short" : "long",
      size: plain(Math.abs(Number(position.szi))),
      entryPrice: plain(position.entryPx),
      positionValue: plain(position.positionValue, 2),
      unrealizedPnl: plain(position.unrealizedPnl, 2),
      inProfit: Number(position.unrealizedPnl) >= 0,
      leverage: `${position.leverage.value}x ${position.leverage.type}`,
      liquidationPrice: position.liquidationPx
        ? plain(position.liquidationPx)
        : null,
    }));

  // Spot sizes go to 8 places so small balances still show a number instead of
  // rounding to a confusing "0"; anything below that is dust and is dropped.
  const spot: HyperliquidSpot[] = (spotState.balances ?? [])
    .map((balance) => ({
      coin: balance.coin,
      total: plain(balance.total, 8),
      available: plain(Number(balance.total) - Number(balance.hold), 8),
    }))
    .filter((balance) => Number(balance.total) !== 0)
    .sort((a, b) => a.coin.localeCompare(b.coin));

  return {
    address,
    // A missing role means Hyperliquid has no account for this address at all,
    // which is different from an account that happens to be empty.
    exists: userRole.role !== "missing",
    role: userRole.role,
    accountValue: plain(state.marginSummary?.accountValue, 2),
    withdrawable: plain(state.withdrawable, 2),
    marginUsed: plain(state.marginSummary?.totalMarginUsed, 2),
    positions,
    spot,
    fetchedAt: new Date().toISOString(),
  };
}

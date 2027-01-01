import "server-only";

import type { Address } from "viem";
import { CHAINS, type ChainKey } from "./chains";
import { formatAmount } from "./format";
import type { HistoryItem } from "./types";

/**
 * Recent activity comes from a Blockscout v2 indexer. A wallet cannot derive
 * history from RPC alone once the account has more than a handful of moves, so
 * this is the one piece of Phase 0 that is explicitly a third-party service.
 */
type BlockscoutAddress =
  | { hash?: string | null; name?: string | null; is_contract?: boolean | null }
  | null;

type BlockscoutTx = {
  hash?: string | null;
  from?: BlockscoutAddress;
  to?: BlockscoutAddress;
  value?: string | null;
  status?: string | null;
  timestamp?: string | null;
  method?: string | null;
  fee?: { value?: string | null } | null;
};

type BlockscoutTokenTransfer = {
  transaction_hash?: string | null;
  from?: BlockscoutAddress;
  to?: BlockscoutAddress;
  total?: { value?: string | null; decimals?: string | null } | null;
  token?: {
    symbol?: string | null;
    name?: string | null;
    decimals?: string | null;
  } | null;
  timestamp?: string | null;
  method?: string | null;
};

type BlockscoutPage<T> = { items?: T[] | null };

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(9_000),
  });
  if (!response.ok) {
    throw new Error(`Indexer responded ${response.status}`);
  }
  return (await response.json()) as T;
}

function toBigInt(value: string | null | undefined): bigint {
  if (!value) return 0n;
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}

/** Blockscout timestamps carry 6 fractional digits; JS parses 3 reliably. */
function parseTimestamp(value: string | null | undefined): number {
  if (!value) return 0;
  const normalized = value.replace(/(\.\d{3})\d+/, "$1");
  const parsed = Date.parse(normalized);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function statusOf(status: string | null | undefined): HistoryItem["status"] {
  if (status === "ok" || status === "success") return "success";
  if (!status || status === "pending") return "pending";
  return "failed";
}

function directionOf(
  from: string | null | undefined,
  to: string | null | undefined,
  viewer: string,
): HistoryItem["direction"] {
  const lowerViewer = viewer.toLowerCase();
  const outgoing = from?.toLowerCase() === lowerViewer;
  const incoming = to?.toLowerCase() === lowerViewer;
  if (outgoing && incoming) return "self";
  return outgoing ? "out" : "in";
}

export async function fetchHistory(
  chainKey: ChainKey,
  address: Address,
  limit = 12,
): Promise<HistoryItem[]> {
  const config = CHAINS[chainKey];
  const base = `${config.blockscoutApi}/addresses/${address}`;

  const [txsResult, transfersResult] = await Promise.allSettled([
    getJson<BlockscoutPage<BlockscoutTx>>(`${base}/transactions`),
    getJson<BlockscoutPage<BlockscoutTokenTransfer>>(
      `${base}/token-transfers?type=ERC-20`,
    ),
  ]);

  if (txsResult.status === "rejected" && transfersResult.status === "rejected") {
    throw new Error("Indexer unreachable");
  }

  const tokenItems: HistoryItem[] = [];
  if (transfersResult.status === "fulfilled") {
    for (const transfer of transfersResult.value.items ?? []) {
      const hash = transfer.transaction_hash;
      const from = transfer.from?.hash;
      if (!hash || !from) continue;
      const decimals = Number(transfer.token?.decimals ?? "18") || 18;
      tokenItems.push({
        hash,
        from,
        to: transfer.to?.hash ?? null,
        direction: directionOf(from, transfer.to?.hash, address),
        kind: "token",
        assetSymbol: transfer.token?.symbol ?? "TOKEN",
        valueFormatted: formatAmount(
          toBigInt(transfer.total?.value),
          decimals,
          6,
        ),
        status: "success",
        timestamp: parseTimestamp(transfer.timestamp),
        method: transfer.method ?? null,
        feeFormatted: null,
        toIsContract: Boolean(transfer.to?.is_contract),
      });
    }
  }

  // A token transfer also appears in the native transaction list with a value
  // of zero; keeping both would show the same hash twice.
  const tokenHashes = new Set(tokenItems.map((item) => item.hash));

  const nativeItems: HistoryItem[] = [];
  if (txsResult.status === "fulfilled") {
    for (const tx of txsResult.value.items ?? []) {
      const hash = tx.hash;
      const from = tx.from?.hash;
      if (!hash || !from || tokenHashes.has(hash)) continue;
      nativeItems.push({
        hash,
        from,
        to: tx.to?.hash ?? null,
        direction: directionOf(from, tx.to?.hash, address),
        kind: "native",
        assetSymbol: config.nativeCurrency.symbol,
        valueFormatted: formatAmount(
          toBigInt(tx.value),
          config.nativeCurrency.decimals,
          6,
        ),
        status: statusOf(tx.status),
        timestamp: parseTimestamp(tx.timestamp),
        method: tx.method ?? null,
        feeFormatted: tx.fee?.value
          ? formatAmount(toBigInt(tx.fee.value), 18, 8)
          : null,
        toIsContract: Boolean(tx.to?.is_contract),
      });
    }
  }

  return [...tokenItems, ...nativeItems]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, limit);
}

"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import type { ChainKey } from "@/lib/chains";
import { relativeTime, shortAddress } from "@/lib/format";
import type { HistoryResponse } from "@/lib/types";

type Props = {
  chainKey: ChainKey;
  address: Address;
  explorerUrl: string;
};

export function Transactions({ chainKey, address, explorerUrl }: Props) {
  const query = useQuery<HistoryResponse>({
    queryKey: ["history", chainKey, address],
    queryFn: async () => {
      const response = await fetch(
        `/api/history?chain=${chainKey}&address=${address}`,
      );
      if (!response.ok) throw new Error("History request failed");
      return (await response.json()) as HistoryResponse;
    },
    refetchInterval: 30_000,
  });

  if (query.isPending) {
    return <p className="tiny muted">Loading activity…</p>;
  }

  if (query.isError) {
    return <p className="tiny muted">Activity could not be loaded.</p>;
  }

  const { items, error } = query.data;

  if (error) {
    return <p className="tiny muted">{error}</p>;
  }

  if (items.length === 0) {
    return <p className="tiny muted">No transactions on this chain yet.</p>;
  }

  return (
    <ul className="tx-list">
      {items.map((item, index) => {
        const counterparty =
          item.direction === "out" ? item.to : item.direction === "in" ? item.from : null;
        return (
          <li key={`${item.hash}-${index}`}>
            <a
              className="tx"
              href={`${explorerUrl}/tx/${item.hash}`}
              target="_blank"
              rel="noreferrer"
            >
              <span
                className={
                  item.direction === "in"
                    ? "tx-dir tx-in"
                    : item.direction === "self"
                      ? "tx-dir tx-self"
                      : "tx-dir tx-out"
                }
              >
                {item.direction === "in" ? "↓" : item.direction === "self" ? "↺" : "↑"}
              </span>
              <span className="tx-main">
                <span className="tx-title">
                  {item.direction === "in"
                    ? "Received"
                    : item.direction === "self"
                      ? "Self transfer"
                      : item.kind === "token"
                        ? `Sent ${item.assetSymbol}`
                        : "Sent"}
                  {counterparty && (
                    <span className="muted"> · {shortAddress(counterparty)}</span>
                  )}
                </span>
                <span className="tiny muted">
                  {item.method && item.method !== "transfer"
                    ? `${item.method} · `
                    : ""}
                  {relativeTime(item.timestamp)}
                  {item.status === "failed" ? " · failed" : ""}
                </span>
              </span>
              <span className="tx-amount mono">
                {item.direction === "in" ? "+" : item.direction === "out" ? "−" : ""}
                {item.valueFormatted} {item.assetSymbol}
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

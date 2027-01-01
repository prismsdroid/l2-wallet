"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { getAddress, isAddress, type Address } from "viem";
import { shortAddress } from "@/lib/format";
import type { HyperliquidAccount } from "@/lib/types";

const STORAGE_KEY = "l2-wallet.hyperliquid-address";

/** Spot lists on active accounts run to dozens of tokens; show the first few. */
const SPOT_ROWS = 8;

function usd(value: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return amount.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
}

function signedUsd(value: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return `${amount < 0 ? "−" : "+"}${usd(String(Math.abs(amount)))}`;
}

/**
 * Read-only Hyperliquid account card. The address is kept in localStorage so a
 * wallet stays tracked between visits; no key material is involved, and the
 * card cannot place an order.
 */
export function HyperliquidPanel({ address }: { address: Address | null }) {
  const [tracked, setTracked] = useState<Address | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved && isAddress(saved, { strict: false })) {
        setTracked(getAddress(saved));
      }
    } catch {
      // Storage can be blocked; tracking then lasts for this page only.
    }
    setHydrated(true);
  }, []);

  const target = tracked ?? address;

  const query = useQuery<HyperliquidAccount>({
      queryKey: ["hyperliquid", target],
    enabled: hydrated && Boolean(target),
    refetchInterval: 60_000,
    queryFn: async () => {
      if (!target) throw new Error("No Hyperliquid address to read.");
      const response = await fetch(`/api/hyperliquid?address=${target}`);
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(body?.error ?? "Could not read this Hyperliquid account.");
      }
      return (await response.json()) as HyperliquidAccount;
    },
  });

  function track(next: Address | null) {
    setTracked(next);
    try {
      if (next) window.localStorage.setItem(STORAGE_KEY, next);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage failures: the card still works for this visit.
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = value.trim();
    if (!raw) {
      setError("Paste your Hyperliquid address.");
      return;
    }
    if (!isAddress(raw, { strict: false })) {
      setError(
        "That is not a valid EVM address. Expected 0x followed by 40 hex characters.",
      );
      return;
    }
    setError(null);
    setValue("");
    track(getAddress(raw));
  }

  const data = query.data;
  const loading = !hydrated || query.isPending;
  const spotRows = data?.spot.slice(0, SPOT_ROWS) ?? [];
  const hiddenSpot = data ? data.spot.length - spotRows.length : 0;
  const emptyWallet =
    data && data.exists && data.positions.length === 0 && data.spot.length === 0;

  return (
    <section className="panel hl-card">
      <header className="panel-head">
        <div>
          <h2>Hyperliquid</h2>
          <p className="tiny muted">
            Perps and spot ledger{target ? ` · ${shortAddress(target, 6)}` : ""}
          </p>
        </div>
        <span className="badge">read only</span>
      </header>

      <div className="hl-track">
        <div className="hl-track-now">
          <span className="tiny muted">Tracking</span>
          {tracked ? (
            <>
              <span className="mono">{shortAddress(tracked, 6)}</span>
              <button
                type="button"
                className="lk-inline"
                onClick={() => {
                  setError(null);
                  track(null);
                }}
              >
                Stop tracking
              </button>
            </>
          ) : address ? (
            <>
              <span className="mono">{shortAddress(address, 6)}</span>
              <span className="tiny muted">the address above</span>
            </>
          ) : (
            <span className="tiny muted">nothing yet</span>
          )}
        </div>
        <form className="hl-track-form" onSubmit={handleSubmit}>
          <input
            className="input"
            placeholder="Your Hyperliquid address 0x…"
            value={value}
            spellCheck={false}
            autoComplete="off"
            aria-label="Hyperliquid address to track"
            onChange={(event) => setValue(event.target.value)}
          />
          <button className="btn btn-ghost" type="submit">
            Track
          </button>
        </form>
      </div>

      {error && <p className="tiny danger">{error}</p>}

      {!target ? (
        <p className="muted small">
          Paste your Hyperliquid address above. It is an EVM address, but the
          account lives on the Hyperliquid chain, so the cards above cannot show
          it.
        </p>
      ) : query.isError ? (
        <p className="banner banner-warn">{(query.error as Error).message}</p>
      ) : loading ? (
        <div className="skeleton" />
      ) : !data ? null : !data.exists ? (
        <p className="muted small">
          Hyperliquid has no account at this address yet. Your first deposit from
          Arbitrum creates one, and it keeps the same address.
        </p>
      ) : (
        <>
          <div className="hl-stats">
            <div>
              <span className="tiny muted">Account value</span>
              <span className="hl-stat mono">{usd(data.accountValue)}</span>
            </div>
            <div>
              <span className="tiny muted">Withdrawable</span>
              <span className="hl-stat mono">{usd(data.withdrawable)}</span>
            </div>
            <div>
              <span className="tiny muted">Margin used</span>
              <span className="hl-stat mono">{usd(data.marginUsed)}</span>
            </div>
          </div>

          {emptyWallet ? (
            <p className="tiny muted">
              The account exists but holds nothing right now.
            </p>
          ) : null}

          {data.positions.length > 0 && (
            <div className="hl-block">
              <p className="kicker">Perp positions</p>
              <ul className="hl-pos-list">
                {data.positions.map((position) => (
                  <li className="hl-pos" key={position.coin}>
                    <span className="hl-pos-main">
                      <span className="hl-pos-coin">
                        {position.coin}
                        <span
                          className={
                            position.side === "long"
                              ? "hl-side hl-long"
                              : "hl-side hl-short"
                          }
                        >
                          {position.side}
                        </span>
                      </span>
                      <span className="tiny muted">
                        {position.size} {position.coin} @ $
                        {position.entryPrice} · {position.leverage}
                        {position.liquidationPrice
                          ? ` · liq $${position.liquidationPrice}`
                          : ""}
                      </span>
                    </span>
                    <span className="hl-pos-value mono">
                      {usd(position.positionValue)}
                    </span>
                    <span
                      className={
                        position.inProfit
                          ? "hl-pos-pnl mono hl-up"
                          : "hl-pos-pnl mono hl-down"
                      }
                    >
                      {signedUsd(position.unrealizedPnl)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="hl-block">
            <p className="kicker">Spot</p>
            {data.spot.length === 0 ? (
              <p className="tiny muted">No spot balances.</p>
            ) : (
              <div className="balances">
                {spotRows.map((balance) => (
                  <div className="balance-row" key={balance.coin}>
                    <span className="balance-sym">{balance.coin}</span>
                    <span className="balance-name tiny muted">
                      {balance.available} available
                    </span>
                    <span className="balance-value mono">{balance.total}</span>
                  </div>
                ))}
              </div>
            )}
            {hiddenSpot > 0 && (
              <p className="tiny muted">
                {hiddenSpot} more spot token{hiddenSpot === 1 ? "" : "s"} in this
                account.
              </p>
            )}
          </div>

          <div className="hl-foot">
            <span>
              Read from the public Hyperliquid info API. This card cannot place
              an order or move funds.
            </span>
            <a
              className="link"
              href="https://app.hyperliquid.xyz/trade"
              target="_blank"
              rel="noreferrer"
            >
              Open Hyperliquid ↗
            </a>
          </div>
        </>
      )}
    </section>
  );
}

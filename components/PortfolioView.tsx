"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { getAddress, isAddress, type Address } from "viem";
import { useAccount } from "wagmi";
import {
  CHAINS,
  CHAIN_KEYS,
  CHAIN_LIST,
  chainKeyFromId,
  type ChainKey,
} from "@/lib/chains";
import { formatAmount, shortAddress } from "@/lib/format";
import type {
  ChainPortfolio,
  PortfolioResponse,
  TokenBalance,
} from "@/lib/types";
import { ConnectPanel } from "./ConnectWallet";
import { HyperliquidPanel } from "./HyperliquidPanel";
import { Transactions } from "./Transactions";

function BalanceRow({ token }: { token: TokenBalance }) {
  return (
    <div className="balance-row">
      <span className="balance-sym">{token.symbol}</span>
      <span className="balance-name tiny muted">{token.name}</span>
      <span className={token.error ? "balance-value mono muted" : "balance-value mono"}>
        {token.error ? "—" : token.formatted}
      </span>
    </div>
  );
}

/**
 * Sums every readable balance by symbol across both chains. There is no price
 * feed in this build, so the headline is per-asset totals rather than one USD
 * number — inventing a dollar figure would be worse than showing two.
 */
function sumBySymbol(chains: ChainPortfolio[]): { symbol: string; amount: string }[] {
  const totals = new Map<string, { raw: bigint; decimals: number }>();

  for (const chain of chains) {
    for (const token of [chain.native, ...chain.tokens]) {
      if (token.error) continue;
      let raw: bigint;
      try {
        raw = BigInt(token.raw);
      } catch {
        continue;
      }
      const existing = totals.get(token.symbol);
      if (existing) existing.raw += raw;
      else totals.set(token.symbol, { raw, decimals: token.decimals });
    }
  }

  return [...totals.entries()].map(([symbol, value]) => ({
    symbol,
    amount: formatAmount(value.raw, value.decimals, 6),
  }));
}

function CopyAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button className="btn btn-ghost" type="button" onClick={copy}>
      {copied ? "Copied" : "Copy address"}
    </button>
  );
}

function ActivityPanel({ address }: { address: Address }) {
  const [chainKey, setChainKey] = useState<ChainKey>("base-sepolia");
  const config = CHAINS[chainKey];

  return (
    <section className="panel activity-panel">
      <header className="panel-head">
        <div>
          <p className="kicker">Activity</p>
          <h2>Transactions</h2>
        </div>
        <div className="tabs" role="tablist" aria-label="Network">
          {CHAIN_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              className="tab"
              aria-selected={key === chainKey}
              data-active={key === chainKey ? "true" : undefined}
              onClick={() => setChainKey(key)}
            >
              {CHAINS[key].shortName}
            </button>
          ))}
        </div>
      </header>
      <Transactions
        chainKey={chainKey}
        address={address}
        explorerUrl={config.explorerUrl}
      />
    </section>
  );
}

/**
 * Read-only portfolio for any address, with no wallet involved. Same fetch and
 * same rendering as the connected view; it just cannot sign anything.
 */
function WatchForm({ onWatch }: { onWatch: (address: Address) => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = value.trim();
    if (!raw) {
      setError("Paste an address to look up.");
      return;
    }
    if (!isAddress(raw, { strict: false })) {
      setError(
        "That is not a valid EVM address. Expected 0x followed by 40 hex characters.",
      );
      return;
    }
    setError(null);
    onWatch(getAddress(raw));
  }

  return (
    <form className="panel lookup" onSubmit={handleSubmit}>
      <div className="lookup-head">
        <h2>Or look up any address</h2>
        <p className="tiny muted">
          Read-only, no wallet needed. This is the same view a connected wallet
          gets: no keys, no signatures, nothing that can move funds.
        </p>
      </div>
      <div className="lookup-row">
        <input
          className="input"
          placeholder="0x…"
          value={value}
          spellCheck={false}
          autoComplete="off"
          aria-label="Address to look up"
          onChange={(event) => setValue(event.target.value)}
        />
        <button className="btn btn-primary" type="submit">
          Look up
        </button>
      </div>
      {error && <p className="tiny danger">{error}</p>}
    </form>
  );
}

export function PortfolioView() {
  const { address, isConnected, chainId } = useAccount();
  const [watched, setWatched] = useState<Address | null>(null);

  const viewing = watched ?? address ?? null;
  const activeChainKey = chainId ? chainKeyFromId(chainId) : null;

  const query = useQuery<PortfolioResponse>({
    queryKey: ["portfolio", viewing],
    enabled: Boolean(viewing),
    refetchInterval: 30_000,
    queryFn: async () => {
      const response = await fetch(`/api/portfolio?address=${viewing}`);
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(body?.error ?? "Could not read balances.");
      }
      return (await response.json()) as PortfolioResponse;
    },
  });

  if (!viewing) {
    return (
      <div className="page">
        <header className="page-head">
          <p className="kicker">Self-custody L2 wallet</p>
          <h1>Your accounts, on two testnets.</h1>
          <p className="lede">
            Phase 0 is a read-only portfolio over Base Sepolia and Arbitrum
            Sepolia. Connect an existing wallet to see balances and recent
            activity. No keys, no signatures, nothing that can be lost.
          </p>
        </header>
        <ConnectPanel />
        <WatchForm onWatch={setWatched} />
        <HyperliquidPanel address={address ?? null} />
        <section className="facts">
          <div>
            <h3>Reads, never signs</h3>
            <p className="muted tiny">
              Every call on this page is an <span className="mono">eth_call</span>{" "}
              or an indexer query. Signing only appears in the send flow, and
              only after a dry run.
            </p>
          </div>
          <div>
            <h3>Balances from RPC</h3>
            <p className="muted tiny">
              Native and ERC-20 balances are read server-side from each chain so
              the browser is not at the mercy of a public endpoint for reads.
            </p>
          </div>
          <div>
            <h3>History from an indexer</h3>
            <p className="muted tiny">
              Transactions come from a Blockscout indexer. That is the one
              third-party dependency of this phase, and it is replaceable.
            </p>
          </div>
        </section>
      </div>
    );
  }

  const isLookup = watched !== null;
  const chains = query.data?.chains ?? [];
  const totals = sumBySymbol(chains);
  const loading = query.isPending || !query.data;

  return (
    <div className="page">
      <header className="page-head">
        <p className="kicker">
          {isLookup ? "Lookup · read only" : "Account"}
        </p>
        <div className="head-row">
          <h1 className="mono">{shortAddress(viewing, 6)}</h1>
          <span className="badge">
            {isConnected && !isLookup ? "connected" : "read only"}
          </span>
        </div>
        <p className="muted small">
          {isLookup
            ? "No wallet connected, so nothing here can sign."
            : activeChainKey
              ? `Your wallet is on ${CHAINS[activeChainKey].name}.`
              : "Your wallet is on an unsupported network."}
        </p>
      </header>

      {isLookup && (
        <div className="banner banner-row">
          <p className="tiny">
            Read-only view of <span className="mono">{shortAddress(watched, 6)}</span>
            .{" "}
            <Link
              href="#"
              className="link"
              onClick={(event) => {
                event.preventDefault();
                setWatched(null);
              }}
            >
              Stop looking up
            </Link>{" "}
            or connect a wallet to sign.
          </p>
        </div>
      )}

      {query.isError && (
        <p className="banner banner-bad">
          {(query.error as Error).message} Balances may be stale.
        </p>
      )}

      <section className="panel hero">
        <div className="hero-totals">
          {loading ? (
            <div className="skeleton hero-skeleton" />
          ) : totals.length === 0 ? (
            <p className="muted">No readable balances on either testnet.</p>
          ) : (
            totals.map((total) => (
              <div className="hero-figure" key={total.symbol}>
                <span className="hero-amount mono">{total.amount}</span>
                <span className="hero-symbol mono">{total.symbol}</span>
              </div>
            ))
          )}
        </div>

        <div className="hero-breakdown">
          {CHAIN_LIST.map((config) => {
            const data = chains.find((chain) => chain.key === config.key);
            return (
              <div className="hero-breakdown-row" key={config.key}>
                <span>{config.name}</span>
                <span className="mono">
                  {loading
                    ? "…"
                    : data
                      ? [data.native, ...data.tokens]
                          .map((token) =>
                            token.error
                              ? `${token.symbol} —`
                              : `${token.formatted} ${token.symbol}`,
                          )
                          .join(" · ")
                      : "—"}
                </span>
              </div>
            );
          })}
        </div>

        <div className="hero-actions">
          {isConnected && !isLookup && (
            <Link href="/send" className="btn btn-primary">
              Send
            </Link>
          )}
          <CopyAddress address={viewing} />
        </div>
      </section>

      <div className="chain-grid">
        {CHAIN_LIST.map((config) => {
          const data = chains.find((chain) => chain.key === config.key);
          return (
            <section key={config.key} className="panel chain-card">
              <header className="panel-head">
                <div>
                  <h2>{config.name}</h2>
                  <p className="tiny muted mono">chain id {config.chainId}</p>
                </div>
                <a
                  className="tiny link"
                  href={`${config.explorerUrl}/address/${viewing}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Explorer ↗
                </a>
              </header>

              {data?.error ? (
                <p className="banner banner-warn">{data.error}</p>
              ) : null}

              <div className="balances">
                {loading || !data ? (
                  <div className="skeleton" />
                ) : (
                  <>
                    <BalanceRow token={data.native} />
                    {data.tokens.map((token) => (
                      <BalanceRow key={token.address} token={token} />
                    ))}
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <HyperliquidPanel address={viewing} />

      <ActivityPanel address={viewing} />
    </div>
  );
}

"use client";

import { useState } from "react";
import { useAccount } from "wagmi";

type Faucet = {
  label: string;
  detail: string;
  href: string;
};

const GROUPS: { title: string; note: string; faucets: Faucet[] }[] = [
  {
    title: "ETH on Base Sepolia",
    note: "Chain ID 84532. Rate limits are per wallet, usually one drip a day.",
    faucets: [
      {
        label: "Coinbase Developer Platform",
        detail: "Up to 0.1 ETH per 24 h, plus USDC",
        href: "https://portal.cdp.coinbase.com/onchain-tools/faucet",
      },
      {
        label: "Alchemy",
        detail: "0.1 ETH per 24 h",
        href: "https://www.alchemy.com/faucets/base-sepolia",
      },
      {
        label: "QuickNode",
        detail: "Small drip, no account",
        href: "https://faucet.quicknode.com/base/sepolia",
      },
    ],
  },
  {
    title: "ETH on Arbitrum Sepolia",
    note: "Chain ID 421614. This is a separate balance from Base Sepolia.",
    faucets: [
      {
        label: "Alchemy",
        detail: "0.1 ETH per 24 h",
        href: "https://www.alchemy.com/faucets/arbitrum-sepolia",
      },
      {
        label: "QuickNode",
        detail: "Small drip, no account",
        href: "https://faucet.quicknode.com/arbitrum/sepolia",
      },
    ],
  },
  {
    title: "USDC on both",
    note: "Circle sends test USDC to either testnet. Pick the network on their page.",
    faucets: [
      {
        label: "Circle faucet",
        detail: "20 USDC per request, every 2 h",
        href: "https://faucet.circle.com",
      },
    ],
  },
];

export function FaucetPanel() {
  const { address, isConnected } = useAccount();
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="panel faucet-panel">
      <header className="panel-head">
        <div>
          <p className="kicker">Test funds</p>
          <h2>Get gas and USDC</h2>
        </div>
        <span className="badge">free · no card</span>
      </header>

      <p className="small muted">
        Every faucet below asks for a wallet address and sends test tokens. This
        app has no on-ramp: no payment, no card, and testnet tokens are worth
        nothing. Paste your address on the faucet page.
      </p>

      {isConnected && address ? (
        <div className="faucet-address">
          <span className="mono break">{address}</span>
          <button className="btn btn-ghost" type="button" onClick={copy}>
            {copied ? "Copied" : "Copy address"}
          </button>
        </div>
      ) : (
        <p className="banner banner-warn">
          Connect a wallet first, so you have an address to paste into a faucet.
        </p>
      )}

      <div className="faucet-grid">
        {GROUPS.map((group) => (
          <div key={group.title} className="faucet-group">
            <h3>{group.title}</h3>
            <p className="tiny muted">{group.note}</p>
            <ul className="faucet-links">
              {group.faucets.map((faucet) => (
                <li key={faucet.href}>
                  <a
                    className="faucet-link"
                    href={faucet.href}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span>{faucet.label}</span>
                    <span className="tiny muted">{faucet.detail}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <p className="tiny muted">
        Faucets open in a new tab. Your key never leaves your wallet, and this
        page never asks for it.
      </p>
    </section>
  );
}

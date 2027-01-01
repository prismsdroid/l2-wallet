"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ConnectButton } from "./ConnectWallet";

const links = [
  { href: "/", label: "Portfolio" },
  { href: "/send", label: "Send" },
  { href: "/swap", label: "Swap" },
];

export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand">
          <span className="brand-mark" aria-hidden />
          <span>
            L2 Wallet
            <span className="badge badge-testnet">testnet</span>
          </span>
        </Link>
        <nav className="nav">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              data-active={pathname === link.href ? "true" : undefined}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <ConnectButton />
      </div>
    </header>
  );
}

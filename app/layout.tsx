import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { Providers } from "./providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "L2 Wallet — testnet",
  description:
    "Self-custody L2 wallet preview: read-only portfolio and a simulated send flow on Base Sepolia and Arbitrum Sepolia.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="ambient" aria-hidden />
        <Providers>
          <SiteHeader />
          <main className="main">{children}</main>
          <footer className="footer">
            <p className="tiny muted">
              Testnet only. This build holds no keys, takes no fee and has not
              been security reviewed. Do not use it with real funds.
            </p>
          </footer>
        </Providers>
      </body>
    </html>
  );
}

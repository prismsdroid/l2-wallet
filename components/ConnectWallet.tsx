"use client";

import { useAccount, useConnect, useConnectors, useDisconnect } from "wagmi";
import { CHAINS, chainKeyFromId } from "@/lib/chains";
import { shortAddress } from "@/lib/format";
import { hasWalletConnect } from "@/lib/wagmi";

function useConnectError(): string | null {
  const { error } = useConnect();
  if (!error) return null;
  const message = error.message ?? "";
  if (/rejected|denied/i.test(message)) return "Connection request was rejected.";
  if (/no provider|not found|undefined/i.test(message)) {
    return "No browser wallet found. Install a wallet extension, or set a WalletConnect project id to use a mobile wallet.";
  }
  return message.split("\n")[0] ?? "Could not connect.";
}

export function ConnectButton() {
  const { address, isConnected, chainId } = useAccount();
  const { connect, isPending } = useConnect();
  const connectors = useConnectors();
  const { disconnect } = useDisconnect();
  const error = useConnectError();

  if (isConnected && address) {
    const chainKey = chainId ? chainKeyFromId(chainId) : null;
    return (
      <div className="account-chip">
        <span className="badge">
          {chainKey ? CHAINS[chainKey].shortName : `Chain ${chainId}`}
        </span>
        <span className="mono">{shortAddress(address)}</span>
        <button className="btn btn-quiet" onClick={() => disconnect()}>
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <details className="connect-pop">
      <summary className="btn btn-primary">
        {isPending ? "Connecting…" : "Connect wallet"}
      </summary>
      <div className="connect-menu">
        {connectors.map((connector) => (
          <button
            key={connector.uid}
            className="connect-option"
            disabled={isPending}
            onClick={() => connect({ connector })}
          >
            <span>{connector.name}</span>
            <span className="muted tiny">
              {connector.type === "walletConnect" ? "QR / mobile" : "injected"}
            </span>
          </button>
        ))}
        {!hasWalletConnect && (
          <p className="tiny muted connect-hint">
            WalletConnect is off. Set NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID to
            add QR and mobile wallets.
          </p>
        )}
        {error && <p className="tiny danger">{error}</p>}
      </div>
    </details>
  );
}

export function ConnectPanel() {
  const { connect, isPending } = useConnect();
  const connectors = useConnectors();
  const error = useConnectError();

  return (
    <section className="panel connect-panel">
      <p className="kicker">Phase 0 · read only</p>
      <h2>Connect a wallet to look around</h2>
      <p className="muted">
        This screen only reads. No key material is created, imported or held by
        this app, and nothing here can move funds.
      </p>
      <div className="connect-options">
        {connectors.map((connector) => (
          <button
            key={connector.uid}
            className="btn btn-primary"
            disabled={isPending}
            onClick={() => connect({ connector })}
          >
            {isPending ? "Connecting…" : connector.name}
          </button>
        ))}
      </div>
      {!hasWalletConnect && (
        <p className="tiny muted">
          Browser wallets are detected through EIP-6963. Add a WalletConnect
          project id to enable QR and mobile wallets.
        </p>
      )}
      {error && <p className="tiny danger">{error}</p>}
    </section>
  );
}

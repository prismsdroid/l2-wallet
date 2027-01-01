"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { type Address, type Hex } from "viem";
import {
  useAccount,
  useSendTransaction,
  useSwitchChain,
  useWaitForTransactionReceipt,
} from "wagmi";
import { CHAINS, CHAIN_KEYS, chainKeyFromId, type ChainKey } from "@/lib/chains";
import { shortAddress } from "@/lib/format";
import {
  assetsForChain,
  describeError,
  simulateSend,
  type BalanceChange,
  type Simulation,
} from "@/lib/send";
import { ConnectPanel } from "./ConnectWallet";

const NATIVE_ID = "native";

/**
 * Wallets answer a request to switch to a chain they have never seen with
 * EIP-1193 code 4902 instead of switching, and wagmi does not add the network
 * for you. Catch exactly that refusal so the caller can call
 * `wallet_addEthereumChain` and retry rather than failing the send.
 */
function isUnknownChainError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    const node = current as {
      code?: number;
      message?: string;
      details?: string;
      cause?: unknown;
    };
    if (node.code === 4902) return true;
    const text = `${node.details ?? ""} ${node.message ?? ""}`.toLowerCase();
    if (text.includes("unrecognized chain") || text.includes("4902")) return true;
    current = node.cause;
  }
  return false;
}

function labelFor(value: string): string {
  return value.startsWith("0x") ? shortAddress(value, 6) : value;
}

function ChangeRow({ change }: { change: BalanceChange }) {
  return (
    <div className="change-row">
      <span className="change-label mono">{labelFor(change.label)}</span>
      <span className={change.direction === "out" ? "mono neg" : "mono pos"}>
        {change.direction === "out" ? "−" : "+"}
        {change.amount} {change.symbol}
      </span>
    </div>
  );
}

export function SendFlow() {
  const { address, chainId, isConnected, connector } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { sendTransactionAsync } = useSendTransaction();
  const queryClient = useQueryClient();

  const [chainKey, setChainKey] = useState<ChainKey>("base-sepolia");
  const [assetId, setAssetId] = useState<string>(NATIVE_ID);
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<`0x${string}` | undefined>(undefined);

  const config = CHAINS[chainKey];
  const assets = useMemo(() => assetsForChain(chainKey), [chainKey]);
  const asset = assets.find((item) => item.id === assetId) ?? assets[0];

  const receipt = useWaitForTransactionReceipt({ hash: txHash });

  // Any edit invalidates the previous dry run: the user must never sign bytes
  // that were simulated for a different recipient, amount or chain.
  useEffect(() => {
    setSimulation(null);
    setError(null);
  }, [chainKey, assetId, recipient, amount]);

  useEffect(() => {
    setAssetId(NATIVE_ID);
  }, [chainKey]);

  useEffect(() => {
    if (receipt.isSuccess) {
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      queryClient.invalidateQueries({ queryKey: ["history"] });
    }
  }, [receipt.isSuccess, queryClient]);

  if (!isConnected || !address) {
    return (
      <>
        <ConnectPanel />
        <p className="banner banner-warn">
          The send flow needs a wallet to sign with. Nothing is sent until you
          press sign, and only after a successful dry run.
        </p>
      </>
    );
  }

  const connectedChainKey = chainId ? chainKeyFromId(chainId) : null;
  const wrongChain = chainId !== config.chainId;

  async function handleSimulate() {
    if (!address) return;
    setSimulating(true);
    setError(null);
    setSimulation(null);
    setTxHash(undefined);
    try {
      const result = await simulateSend({
        chainKey,
        account: address,
        to: recipient,
        asset,
        amount,
      });
      setSimulation(result);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setSimulating(false);
    }
  }

  async function ensureWalletChain(): Promise<void> {
    const target = config.chainId as 84532 | 421614;
    try {
      await switchChainAsync({ chainId: target });
      return;
    } catch (caught) {
      if (!isUnknownChainError(caught)) throw caught;
    }
    const provider = (await connector?.getProvider()) as
      | {
          request: (args: {
            method: string;
            params?: unknown[];
          }) => Promise<unknown>;
        }
      | undefined;
    if (!provider) {
      throw new Error(
        `Your wallet does not know ${config.name}. Add it manually — chain ID ${config.chainId}, RPC ${config.rpcUrl}.`,
      );
    }
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: `0x${config.chainId.toString(16)}`,
          chainName: config.name,
          nativeCurrency: {
            name: config.nativeCurrency.symbol,
            symbol: config.nativeCurrency.symbol,
            decimals: config.nativeCurrency.decimals,
          },
          rpcUrls: [config.rpcUrl],
          blockExplorerUrls: [config.explorerUrl],
        },
      ],
    });
    await switchChainAsync({ chainId: target });
  }

  async function handleSign() {
    if (!simulation || !simulation.ok) return;
    setSending(true);
    setError(null);
    try {
      if (chainId !== config.chainId) {
        await ensureWalletChain();
      }
      // Sign the exact call the dry run approved — not a rebuild from the form.
      const hash = await sendTransactionAsync({
        to: simulation.call.to,
        value: BigInt(simulation.call.value),
        data: (simulation.call.data ?? undefined) as Hex | undefined,
        chainId: config.chainId as 84532 | 421614,
      });
      setTxHash(hash);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setSending(false);
    }
  }

  const youRows = simulation?.changes.filter((row) => row.group === "you") ?? [];
  const recipientRows =
    simulation?.changes.filter((row) => row.group === "recipient") ?? [];

  return (
    <div className="send-layout">
      <section className="panel form">
        <div className="row-2">
          <label className="field">
            <span>Network</span>
            <select
              className="select"
              value={chainKey}
              onChange={(event) => setChainKey(event.target.value as ChainKey)}
            >
              {CHAIN_KEYS.map((key) => (
                <option key={key} value={key}>
                  {CHAINS[key].name} · {CHAINS[key].chainId}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Asset</span>
            <select
              className="select"
              value={assetId}
              onChange={(event) => setAssetId(event.target.value)}
            >
              {assets.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.symbol}
                  {item.kind === "native" ? " (gas token)" : ""}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="field">
          <span>Recipient</span>
          <input
            className="input mono"
            placeholder="0x…"
            value={recipient}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setRecipient(event.target.value)}
          />
          <span className="hint tiny">
            Checked for length and EIP-55 checksum before anything is built.
          </span>
        </label>

        <label className="field">
          <span>Amount</span>
          <div className="amount-row">
            <input
              className="input mono"
              inputMode="decimal"
              placeholder="0.0"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
            <span className="amount-sym mono">{asset.symbol}</span>
          </div>
          <span className="hint tiny">
            {asset.decimals} decimals · sends exactly this amount, no fee taken
            by this app.
          </span>
        </label>

        {wrongChain && (
          <p className="banner banner-warn">
            Your wallet is on{" "}
            {connectedChainKey ? CHAINS[connectedChainKey].name : `chain ${chainId}`}
            . The dry run still works; signing will ask the wallet to switch to{" "}
            {config.name}, adding it to the wallet first if it is not there yet.
          </p>
        )}

        <div className="send-actions">
          <button
            className="btn btn-ghost"
            onClick={handleSimulate}
            disabled={simulating || !recipient || !amount}
          >
            {simulating ? "Dry running…" : "Simulate"}
          </button>
          <button
            className="btn btn-primary"
            onClick={handleSign}
            disabled={!simulation?.ok || sending}
          >
            {sending ? "Waiting for wallet…" : "Sign & send"}
          </button>
        </div>

        {!simulation && (
          <p className="hint tiny">
            Simulate first. Signing stays disabled until a dry run passes, so a
            transaction that would revert never reaches your wallet.
          </p>
        )}

        {error && <p className="banner banner-bad">{error}</p>}
      </section>

      {simulation && (
        <section
          className={
            simulation.ok ? "panel sim sim-ok" : "panel sim sim-bad"
          }
        >
          <header className="panel-head">
            <div>
              <p className="kicker">Dry run · {simulation.chainName}</p>
              <h2>
                {simulation.ok
                  ? "This transaction would succeed"
                  : "This transaction would not go through"}
              </h2>
            </div>
            <span className={simulation.ok ? "badge badge-ok" : "badge badge-bad"}>
              {simulation.ok ? "passed" : "blocked"}
            </span>
          </header>

          {simulation.errors.length > 0 && (
            <ul className="issue-list issue-bad">
              {simulation.errors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          )}

          {simulation.warnings.length > 0 && (
            <ul className="issue-list issue-warn">
              {simulation.warnings.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          )}

          {simulation.checksumWarning && (
            <p className="banner banner-warn">{simulation.checksumWarning}</p>
          )}

          <div className="change-grid">
            <div>
              <h3 className="section-label">Your balance changes</h3>
              {youRows.map((row) => (
                <ChangeRow key={`${row.label}-${row.amount}`} change={row} />
              ))}
            </div>
            <div>
              <h3 className="section-label">Recipient receives</h3>
              {recipientRows.map((row) => (
                <ChangeRow key={`${row.label}-${row.amount}`} change={row} />
              ))}
            </div>
          </div>

          <dl className="facts-list">
            <div>
              <dt>Network fee, worst case</dt>
              <dd className="mono">
                {simulation.feeFormatted} {simulation.feeSymbol}
              </dd>
            </div>
            <div>
              <dt>Your {simulation.feeSymbol} after, worst case</dt>
              <dd className="mono">
                {simulation.nativeAfterFormatted ?? "—"} {simulation.feeSymbol}
              </dd>
            </div>
            <div>
              <dt>Recipient</dt>
              <dd className="mono">
                {simulation.recipientIsContract ? "contract" : "wallet"} ·{" "}
                {simulation.recipient
                  ? shortAddress(simulation.recipient, 6)
                  : "—"}
              </dd>
            </div>
            {simulation.call.data && (
              <div>
                <dt>Token contract (the call target)</dt>
                <dd className="mono">{shortAddress(simulation.call.to, 6)}</dd>
              </div>
            )}
          </dl>

          <details className="tech">
            <summary>Technical details of the simulated call</summary>
            <dl>
              <div>
                <dt>to</dt>
                <dd className="mono break">{simulation.call.to}</dd>
              </div>
              <div>
                <dt>value</dt>
                <dd className="mono">{simulation.call.value} wei</dd>
              </div>
              <div>
                <dt>data</dt>
                <dd className="mono break">
                  {simulation.call.data ?? "none (plain transfer)"}
                </dd>
              </div>
              <div>
                <dt>gas estimate</dt>
                <dd className="mono">{simulation.gas}</dd>
              </div>
              <div>
                <dt>maxFeePerGas</dt>
                <dd className="mono">{simulation.maxFeePerGas} wei</dd>
              </div>
              <div>
                <dt>maxPriorityFeePerGas</dt>
                <dd className="mono">
                  {simulation.maxPriorityFeePerGas ?? "—"} wei
                </dd>
              </div>
            </dl>
            <p className="tiny muted">
              These are the exact bytes the signature covers. Editing any field
              above discards this dry run.
            </p>
          </details>

          {wrongChain && simulation.ok && (
            <p className="hint tiny">
              Signing will first ask your wallet to switch to {config.name}.
            </p>
          )}
        </section>
      )}

      {txHash && (
        <section className="panel receipt">
          <p className="kicker">Submitted</p>
          <a
            className="mono break link"
            href={`${config.explorerUrl}/tx/${txHash}`}
            target="_blank"
            rel="noreferrer"
          >
            {txHash}
          </a>
          <p className="tiny muted">
            {receipt.isLoading
              ? "Waiting for the first confirmation…"
              : receipt.isSuccess
                ? `Confirmed in block ${receipt.data.blockNumber?.toString() ?? "?"}.`
                : receipt.isError
                  ? "The node reported an error while waiting. Check the explorer before retrying."
                  : ""}
          </p>
        </section>
      )}
    </div>
  );
}

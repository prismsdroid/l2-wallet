"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { type Hex } from "viem";
import {
  useAccount,
  useSendTransaction,
  useSwitchChain,
  useWaitForTransactionReceipt,
} from "wagmi";
import { CHAINS, CHAIN_KEYS, chainKeyFromId, type ChainKey } from "@/lib/chains";
import { shortAddress } from "@/lib/format";
import { describeError } from "@/lib/send";
import {
  routerFor,
  simulateSwap,
  swapAssets,
  type SwapAsset,
  type SwapSimulation,
} from "@/lib/swap";
import { ConnectPanel } from "./ConnectWallet";

/**
 * Same refusal as in the send flow: a wallet that has never seen the chain
 * answers 4902 instead of switching, so add the chain and try once more.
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

export function SwapFlow() {
  const { address, chainId, isConnected, connector } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { sendTransactionAsync } = useSendTransaction();
  const queryClient = useQueryClient();

  const [chainKey, setChainKey] = useState<ChainKey>("base-sepolia");
  const [payId, setPayId] = useState<SwapAsset["id"]>("eth");
  const [amount, setAmount] = useState("");
  const [simulation, setSimulation] = useState<SwapSimulation | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [sending, setSending] = useState(false);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<`0x${string}` | undefined>(undefined);
  const [approveHash, setApproveHash] = useState<`0x${string}` | undefined>(
    undefined,
  );

  const config = CHAINS[chainKey];
  const assets = useMemo(() => swapAssets(chainKey), [chainKey]);
  const paying = assets.find((asset) => asset.id === payId) ?? assets[0];
  const receiving = assets.find((asset) => asset.id !== payId) ?? assets[1];

  const receipt = useWaitForTransactionReceipt({ hash: txHash });
  const approveReceipt = useWaitForTransactionReceipt({ hash: approveHash });

  // The dry run covers one exact input, so any edit throws it away.
  useEffect(() => {
    setSimulation(null);
    setError(null);
    setTxHash(undefined);
  }, [chainKey, payId, amount]);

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
          The swap needs a wallet to sign with. Nothing is swapped until you
          press sign, and only after a successful dry run.
        </p>
      </>
    );
  }

  const connectedChainKey = chainId ? chainKeyFromId(chainId) : null;
  const wrongChain = chainId !== config.chainId;

  async function ensureWalletChain(): Promise<void> {
    const target = config.chainId as 84532 | 421614;
    try {
      await switchChainAsync({ chainId: target });
      return;
    } catch (caught) {
      if (!isUnknownChainError(caught)) throw caught;
    }
    const provider = (await connector?.getProvider()) as
      | { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> }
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

  async function handleQuote() {
    if (!address) return;
    setQuoting(true);
    setError(null);
    setSimulation(null);
    setTxHash(undefined);
    setApproveHash(undefined);
    try {
      const result = await simulateSwap({
        chainKey,
        account: address,
        inId: paying.id,
        outId: receiving.id,
        amount,
      });
      setSimulation(result);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setQuoting(false);
    }
  }

  async function handleApprove() {
    if (!simulation?.approveCall) return;
    setApproving(true);
    setError(null);
    try {
      if (chainId !== config.chainId) await ensureWalletChain();
      const hash = await sendTransactionAsync({
        to: simulation.approveCall.to,
        value: 0n,
        data: simulation.approveCall.data,
        chainId: config.chainId as 84532 | 421614,
      });
      setApproveHash(hash);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setApproving(false);
    }
  }

  async function handleSign() {
    if (!simulation?.ok || !simulation.call.data) return;
    setSending(true);
    setError(null);
    try {
      if (chainId !== config.chainId) await ensureWalletChain();
      // Sign the exact call the dry run approved, never a rebuild from the form.
      const hash = await sendTransactionAsync({
        to: simulation.call.to,
        value: BigInt(simulation.call.value),
        data: simulation.call.data as Hex,
        chainId: config.chainId as 84532 | 421614,
      });
      setTxHash(hash);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setSending(false);
    }
  }

  const canQuote = Boolean(amount) && paying.id !== receiving.id;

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

          <div className="field">
            <span>Router</span>
            <a
              className="mono break link small"
              href={`${config.explorerUrl}/address/${routerFor(chainKey)}`}
              target="_blank"
              rel="noreferrer"
            >
              {shortAddress(routerFor(chainKey), 6)}
            </a>
            <span className="hint tiny">Uniswap v3 SwapRouter02 on {config.name}</span>
          </div>
        </div>

        <label className="field">
          <span>You pay</span>
          <div className="amount-row">
            <input
              className="input mono"
              inputMode="decimal"
              placeholder="0.0"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
            <span className="amount-sym mono">{paying.symbol}</span>
          </div>
          <span className="hint tiny">
            {paying.decimals} decimals · {paying.name}
          </span>
        </label>

        <button
          type="button"
          className="btn btn-quiet swap-toggle"
          onClick={() => {
            setPayId(paying.id === "eth" ? "usdc" : "eth");
            setAmount("");
          }}
        >
          ⇅ Swap direction — pay in {receiving.symbol} instead
        </button>

        <div className="field">
          <span>You receive</span>
          <div className="swap-out">
            {simulation?.ok ? simulation.amountOutFormatted : "0.0"}{" "}
            <span className="muted">{receiving.symbol}</span>
          </div>
          <span className="hint tiny">
            Quoted from the pool. The wallet gets at least{" "}
            {simulation?.ok ? simulation.minOutFormatted : "0.0"}{" "}
            {receiving.symbol} — the quote minus 0.5% slippage.
          </span>
        </div>

        {wrongChain && (
          <p className="banner banner-warn">
            Your wallet is on{" "}
            {connectedChainKey ? CHAINS[connectedChainKey].name : `chain ${chainId}`}
            . The dry run still works; signing will ask the wallet to switch to{" "}
            {config.name}, adding it first if it is not there yet.
          </p>
        )}

        <div className="send-actions">
          <button
            className="btn btn-ghost"
            onClick={handleQuote}
            disabled={quoting || !canQuote}
          >
            {quoting ? "Quoting…" : "Quote"}
          </button>
          <button
            className="btn btn-primary"
            onClick={handleSign}
            disabled={!simulation?.ok || sending}
          >
            {sending ? "Waiting for wallet…" : "Sign & swap"}
          </button>
        </div>

        {!simulation && (
          <p className="hint tiny">
            Quote first. Signing stays disabled until a dry run passes, so a
            swap that would revert never reaches your wallet.
          </p>
        )}

        {error && <p className="banner banner-bad">{error}</p>}
      </section>

      {simulation && (
        <section
          className={simulation.ok ? "panel sim sim-ok" : "panel sim sim-bad"}
        >
          <header className="panel-head">
            <div>
              <p className="kicker">Dry run · {simulation.chainName}</p>
              <h2>
                {simulation.ok
                  ? "This swap would succeed"
                  : simulation.needsApproval
                    ? "One approval needed first"
                    : "This swap would not go through"}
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

          {simulation.needsApproval && simulation.approveCall && (
            <div className="approve-box">
              <p className="tiny muted">
                Approve exactly {simulation.amountInFormatted}{" "}
                {simulation.inSymbol} for the router. No unlimited allowance is
                requested.
              </p>
              <button
                className="btn btn-primary"
                type="button"
                onClick={handleApprove}
                disabled={approving || approveReceipt.isLoading}
              >
                {approving
                  ? "Waiting for wallet…"
                  : approveReceipt.isLoading
                    ? "Confirming…"
                    : `Approve ${simulation.inSymbol}`}
              </button>
              {approveHash && (
                <a
                  className="mono break link tiny"
                  href={`${config.explorerUrl}/tx/${approveHash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {approveHash}
                </a>
              )}
              {approveReceipt.isSuccess && (
                <p className="tiny">
                  Approval confirmed in block{" "}
                  {approveReceipt.data.blockNumber?.toString() ?? "?"}. Press
                  Quote again to dry run the swap.
                </p>
              )}
            </div>
          )}

          <div className="change-grid">
            <div>
              <h3 className="section-label">Your balance changes</h3>
              {simulation.changes
                .filter((row) => row.group === "you")
                .map((row, index) => (
                  <div className="change-row" key={`${row.label}-${index}`}>
                    <span className="change-label mono">{row.label}</span>
                    <span className="mono neg">
                      −{row.amount} {row.symbol}
                    </span>
                  </div>
                ))}
            </div>
            <div>
              <h3 className="section-label">You receive</h3>
              {simulation.changes
                .filter((row) => row.group === "recipient")
                .map((row, index) => (
                  <div className="change-row" key={`${row.label}-${index}`}>
                    <span className="change-label mono">{row.label}</span>
                    <span className="mono pos">
                      +{row.amount} {row.symbol}
                    </span>
                  </div>
                ))}
            </div>
          </div>

          <dl className="facts-list">
            <div>
              <dt>Quoted out</dt>
              <dd className="mono">
                {simulation.amountOutFormatted} {simulation.outSymbol}
              </dd>
            </div>
            <div>
              <dt>Rate</dt>
              <dd className="mono">{simulation.rateFormatted ?? "—"}</dd>
            </div>
            <div>
              <dt>Pool fee tier</dt>
              <dd className="mono">{simulation.feeTierLabel}</dd>
            </div>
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
                <dd className="mono break">{simulation.call.data ?? "none"}</dd>
              </div>
              <div>
                <dt>gas estimate</dt>
                <dd className="mono">{simulation.gas}</dd>
              </div>
              <div>
                <dt>maxFeePerGas</dt>
                <dd className="mono">{simulation.maxFeePerGas} wei</dd>
              </div>
            </dl>
            <p className="tiny muted">
              These are the exact bytes the signature covers. Editing the amount,
              the direction or the network discards this dry run.
            </p>
          </details>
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

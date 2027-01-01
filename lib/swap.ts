import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  erc20Abi,
  http,
  parseAbi,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import { CHAINS, type ChainKey } from "./chains";
import { formatAmount, formatFee } from "./format";
import type { BalanceChange } from "./send";

/**
 * Uniswap SwapRouter02 pays for a native-token leg by wrapping the msg.value it
 * receives, so an ETH -> token swap is one call with value set. The reverse
 * direction sends the WETH leg to the router itself (this address) and then
 * unwraps it, which is why the multicall below exists.
 */
const ADDRESS_THIS: Address = "0x0000000000000000000000000000000000000002";

/** Minimum out is 0.5% under the quote, so a small price move still fills. */
const SLIPPAGE_BPS = 50n;

export type SwapAsset = {
  id: "eth" | "usdc";
  symbol: string;
  name: string;
  decimals: number;
  kind: "native" | "erc20";
  address: Address | null;
};

export function swapAssets(chainKey: ChainKey): SwapAsset[] {
  const config = CHAINS[chainKey];
  const usdc = config.tokens.find((token) => token.symbol === "USDC");
  const assets: SwapAsset[] = [
    {
      id: "eth",
      symbol: config.nativeCurrency.symbol,
      name: "Ether, the gas token of this chain",
      decimals: config.nativeCurrency.decimals,
      kind: "native",
      address: null,
    },
  ];
  if (usdc) {
    assets.push({
      id: "usdc",
      symbol: usdc.symbol,
      name: usdc.name,
      decimals: usdc.decimals,
      kind: "erc20",
      address: usdc.address,
    });
  }
  return assets;
}

export function otherAsset(assets: SwapAsset[], id: SwapAsset["id"]): SwapAsset {
  return assets.find((asset) => asset.id !== id) ?? assets[0];
}

const quoterAbi = parseAbi([
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96)) returns (uint256 amountOut,uint160 sqrtPriceAfterX96,uint32 initializedTicksCrossed,uint256 gasEstimate)",
]);

const routerAbi = parseAbi([
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
  "function unwrapWETH9(uint256 amountMinimum, address recipient) payable",
]);

const multicallAbi = parseAbi([
  "function multicall(bytes[] data) payable returns (bytes[] results)",
]);

export type SwapSimulation = {
  ok: boolean;
  chainKey: ChainKey;
  chainId: number;
  chainName: string;
  inSymbol: string;
  outSymbol: string;
  amountInFormatted: string;
  amountOutFormatted: string;
  minOutFormatted: string;
  /** How much of the output token one input token buys, for display only. */
  rateFormatted: string | null;
  feeTierLabel: string;
  pool: Address | null;
  feeFormatted: string;
  feeSymbol: string;
  gas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string | null;
  nativeAfterFormatted: string | null;
  changes: BalanceChange[];
  warnings: string[];
  errors: string[];
  /** USDC has to be approved to the router before the swap can run. */
  needsApproval: boolean;
  approveCall: { to: Address; value: string; data: Hex } | null;
  /** The exact call that was dry-run; signing replays these bytes. */
  call: { to: Address; value: string; data: Hex | null };
  simulatedAt: number;
};

export type SwapInput = {
  chainKey: ChainKey;
  account: Address;
  inId: SwapAsset["id"];
  outId: SwapAsset["id"];
  amount: string;
};

function feeTierLabel(fee: number): string {
  return `${fee / 10_000}%`;
}

function quoteError(error: unknown): string {
  if (error instanceof BaseError) {
    const revert = error.walk(
      (cause) => cause instanceof ContractFunctionRevertedError,
    );
    if (revert instanceof ContractFunctionRevertedError) {
      return revert.reason ?? revert.data?.errorName ?? "no pool";
    }
    return error.shortMessage || "no pool";
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

export async function simulateSwap(input: SwapInput): Promise<SwapSimulation> {
  const config = CHAINS[input.chainKey];
  const assets = swapAssets(input.chainKey);
  const tokenIn = assets.find((asset) => asset.id === input.inId) ?? assets[0];
  const tokenOut = assets.find((asset) => asset.id === input.outId) ?? assets[1];

  const client = createPublicClient({
    chain: config.chain,
    transport: http(config.rpcUrl, { timeout: 15_000, retryCount: 1 }),
  });

  const errors: string[] = [];
  const warnings: string[] = [];

  const simulation: SwapSimulation = {
    ok: false,
    chainKey: input.chainKey,
    chainId: config.chainId,
    chainName: config.name,
    inSymbol: tokenIn.symbol,
    outSymbol: tokenOut.symbol,
    amountInFormatted: input.amount.trim(),
    amountOutFormatted: "0",
    minOutFormatted: "0",
    rateFormatted: null,
    feeTierLabel: "—",
    pool: null,
    feeFormatted: "—",
    feeSymbol: config.nativeCurrency.symbol,
    gas: "0",
    maxFeePerGas: "0",
    maxPriorityFeePerGas: null,
    nativeAfterFormatted: null,
    changes: [],
    warnings,
    errors,
    needsApproval: false,
    approveCall: null,
    call: { to: config.swap.router, value: "0", data: null },
    simulatedAt: Date.now(),
  };

  if (tokenIn.id === tokenOut.id) {
    errors.push("Pick two different assets.");
    return simulation;
  }

  // ---- 1. Amount, with the same decimals rule as the send form ------------
  let amountIn = 0n;
  const rawAmount = input.amount.trim().replace(",", ".");
  const decimalsEntered = /^\d*\.?\d+$/.test(rawAmount)
    ? (rawAmount.split(".")[1]?.length ?? 0)
    : 0;
  if (!rawAmount) {
    errors.push("Enter an amount to swap.");
  } else if (decimalsEntered > tokenIn.decimals) {
    errors.push(
      `"${input.amount}" has ${decimalsEntered} decimals but ${tokenIn.symbol} only has ${tokenIn.decimals}. Rounding would change the amount, so it is refused.`,
    );
  } else {
    try {
      amountIn = parseUnits(rawAmount, tokenIn.decimals);
      if (amountIn <= 0n) errors.push("The amount must be greater than zero.");
    } catch {
      errors.push(`"${input.amount}" is not a valid amount.`);
    }
  }
  if (errors.length > 0) return simulation;

  // ---- 2. Contracts must exist on this chain ------------------------------
  const [routerCode, quoterCode] = await Promise.all([
    client.getCode({ address: config.swap.router }).catch(() => undefined),
    client.getCode({ address: config.swap.quoter }).catch(() => undefined),
  ]);
  if (!routerCode || routerCode === "0x" || !quoterCode || quoterCode === "0x") {
    errors.push(
      `No Uniswap v3 router found at ${config.swap.router} on ${config.name}. The swap screen refuses to guess an address.`,
    );
    return simulation;
  }

  // ---- 3. Quote every fee tier, keep the best output ----------------------
  const tokenInAddress = tokenIn.kind === "native" ? config.swap.weth : tokenIn.address;
  const tokenOutAddress = tokenOut.kind === "native" ? config.swap.weth : tokenOut.address;
  if (!tokenInAddress || !tokenOutAddress) {
    errors.push("This pair is not configured for this chain.");
    return simulation;
  }

  let best: { fee: number; amountOut: bigint } | null = null;
  let lastQuoteError = "";
  for (const fee of config.swap.feeTiers) {
    try {
      // QuoterV2 is not a view function, so it is called through eth_call and
      // decoded by hand instead of readContract (which refuses nonpayable ABIs).
      const { data: quoteReturn } = await client.call({
        to: config.swap.quoter,
        data: encodeFunctionData({
          abi: quoterAbi,
          functionName: "quoteExactInputSingle",
          args: [
            {
              tokenIn: tokenInAddress,
              tokenOut: tokenOutAddress,
              amountIn,
              fee,
              sqrtPriceLimitX96: 0n,
            },
          ],
        }),
      });
      if (!quoteReturn) throw new Error("empty quote");
      const [amountOut] = decodeFunctionResult({
        abi: quoterAbi,
        functionName: "quoteExactInputSingle",
        data: quoteReturn,
      });
      if (amountOut > 0n && (!best || amountOut > best.amountOut)) {
        best = { fee, amountOut };
      }
    } catch (error) {
      lastQuoteError = quoteError(error);
    }
  }

  if (!best) {
    // Every fee tier failed, so there is no pool to route through on this chain.
    errors.push(
      `No route with liquidity for ${tokenIn.symbol} → ${tokenOut.symbol} on ${config.name}${
        lastQuoteError ? ` (${lastQuoteError})` : ""
      }. Try a smaller amount.`,
    );
    return simulation;
  }

  const { fee, amountOut } = best;
  const minOut = (amountOut * (10_000n - SLIPPAGE_BPS)) / 10_000n;
  simulation.feeTierLabel = feeTierLabel(fee);
  simulation.amountOutFormatted = formatAmount(amountOut, tokenOut.decimals, 8);
  simulation.minOutFormatted = formatAmount(minOut, tokenOut.decimals, 8);
  simulation.rateFormatted = `1 ${tokenIn.symbol} ≈ ${formatAmount(
    (amountOut * 10n ** BigInt(tokenIn.decimals)) / amountIn,
    tokenOut.decimals,
    6,
  )} ${tokenOut.symbol}`;

  // ---- 4. Build the exact call -------------------------------------------
  const swapParams = {
    tokenIn: tokenInAddress,
    tokenOut: tokenOutAddress,
    fee,
    recipient: tokenOut.kind === "native" ? ADDRESS_THIS : input.account,
    amountIn,
    amountOutMinimum: minOut,
    sqrtPriceLimitX96: 0n,
  } as const;

  const swapData = encodeFunctionData({
    abi: routerAbi,
    functionName: "exactInputSingle",
    args: [swapParams],
  });

  let data: Hex;
  let value = 0n;
  if (tokenIn.kind === "native") {
    // SwapRouter02 wraps the msg.value it receives to pay the WETH leg.
    data = swapData;
    value = amountIn;
  } else if (tokenOut.kind === "native") {
    const unwrapData = encodeFunctionData({
      abi: routerAbi,
      functionName: "unwrapWETH9",
      args: [minOut, input.account],
    });
    data = encodeFunctionData({
      abi: multicallAbi,
      functionName: "multicall",
      args: [[swapData, unwrapData]],
    });
  } else {
    data = swapData;
  }

  simulation.call = {
    to: config.swap.router,
    value: value.toString(),
    data,
  };

  // ---- 5. ERC-20 approval -------------------------------------------------
  if (tokenIn.kind === "erc20" && tokenIn.address) {
    const allowance = await client
      .readContract({
        address: tokenIn.address,
        abi: erc20Abi,
        functionName: "allowance",
        args: [input.account, config.swap.router],
      })
      .catch(() => null);
    if (allowance === null) {
      warnings.push(
        `Could not read your ${tokenIn.symbol} allowance, so approval was not checked.`,
      );
    } else if (allowance < amountIn) {
      simulation.needsApproval = true;
      simulation.approveCall = {
        to: tokenIn.address,
        value: "0",
        data: encodeFunctionData({
          abi: erc20Abi,
          functionName: "approve",
          args: [config.swap.router, amountIn],
        }),
      };
      errors.push(
        `The router is not approved to move this ${tokenIn.symbol} yet. Approve exactly this amount, then quote again.`,
      );
    }
  }

  // ---- 6. Dry run ---------------------------------------------------------
  if (!simulation.needsApproval) {
    try {
      await client.call({
        account: input.account,
        to: config.swap.router,
        value,
        data,
      });
      warnings.push(
        "The dry run succeeds against current pool state. A big swap can still move the price or exceed the 0.5% slippage guard.",
      );
    } catch (error) {
      const message =
        error instanceof BaseError
          ? error.shortMessage || error.message.split("\n")[0]
          : error instanceof Error
            ? error.message
            : String(error);
      errors.push(`The swap would fail: ${message}`);
    }
  }

  // ---- 7. Gas, fees, balances --------------------------------------------
  let gas = 0n;
  let maxFeePerGas = 0n;
  let maxPriorityFeePerGas: bigint | null = null;

  try {
    gas = await client.estimateGas({
      account: input.account,
      to: config.swap.router,
      value,
      data,
    });
  } catch (error) {
    errors.push(`Gas estimation failed: ${quoteError(error)}`);
  }
  try {
    const fees = await client.estimateFeesPerGas();
    maxFeePerGas = fees.maxFeePerGas ?? 0n;
    maxPriorityFeePerGas = fees.maxPriorityFeePerGas ?? null;
  } catch {
    warnings.push("Could not read current gas prices. The fee may be stale.");
  }

  const gasCost = gas * maxFeePerGas;
  simulation.gas = gas.toString();
  simulation.maxFeePerGas = maxFeePerGas.toString();
  simulation.maxPriorityFeePerGas = maxPriorityFeePerGas?.toString() ?? null;
  simulation.feeFormatted = formatFee(gasCost);

  const [nativeBalance, inBalance] = await Promise.all([
    client.getBalance({ address: input.account }).catch(() => null),
    tokenIn.kind === "erc20" && tokenIn.address
      ? client
          .readContract({
            address: tokenIn.address,
            abi: erc20Abi,
            functionName: "balanceOf",
            args: [input.account],
          })
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  if (nativeBalance === null) {
    warnings.push(
      `Could not read your ${config.nativeCurrency.symbol} balance, so affordability was not checked.`,
    );
  } else {
    const nativeNeeded = (tokenIn.kind === "native" ? amountIn : 0n) + gasCost;
    simulation.nativeAfterFormatted = formatAmount(
      nativeBalance - nativeNeeded,
      config.nativeCurrency.decimals,
      8,
    );
    if (nativeBalance < nativeNeeded) {
      errors.push(
        tokenIn.kind === "native"
          ? `Not enough ${config.nativeCurrency.symbol}: the swap plus the worst-case fee needs about ${formatAmount(
              nativeNeeded,
              config.nativeCurrency.decimals,
              8,
            )}, you hold ${formatAmount(
              nativeBalance,
              config.nativeCurrency.decimals,
              8,
            )}.`
          : `Not enough ${config.nativeCurrency.symbol} for the network fee: about ${formatFee(
              gasCost,
            )} needed, you hold ${formatAmount(
              nativeBalance,
              config.nativeCurrency.decimals,
              8,
            )}.`,
      );
    }
  }

  if (tokenIn.kind === "erc20" && inBalance !== null && inBalance < amountIn) {
    errors.push(
      `Not enough ${tokenIn.symbol}: you hold ${formatAmount(
        inBalance,
        tokenIn.decimals,
      )} and tried to swap ${simulation.amountInFormatted}.`,
    );
  }

  // ---- 8. Balance changes -------------------------------------------------
  simulation.changes = [
    {
      group: "you",
      label: "You pay",
      symbol: tokenIn.symbol,
      amount: formatAmount(amountIn, tokenIn.decimals, 8),
      direction: "out",
    },
    {
      group: "recipient",
      label: "You receive, at least",
      symbol: tokenOut.symbol,
      amount: simulation.minOutFormatted,
      direction: "in",
    },
  ];
  if (gasCost > 0n) {
    simulation.changes.push({
      group: "you",
      label: `Network fee, worst case — ${config.nativeCurrency.symbol}`,
      symbol: config.nativeCurrency.symbol,
      amount: formatFee(gasCost),
      direction: "out",
    });
  }

  simulation.ok = errors.length === 0;
  return simulation;
}

/** Router address shown in the UI, so the user can check it on the explorer. */
export function routerFor(chainKey: ChainKey): Address {
  return CHAINS[chainKey].swap.router;
}

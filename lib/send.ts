import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  http,
  isAddress,
  parseUnits,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { CHAINS, type ChainKey } from "./chains";
import { formatAmount, formatFee } from "./format";

export type SendAsset = {
  id: string;
  kind: "native" | "erc20";
  symbol: string;
  decimals: number;
  address?: Address;
};

export function assetsForChain(chainKey: ChainKey): SendAsset[] {
  const config = CHAINS[chainKey];
  return [
    {
      id: "native",
      kind: "native",
      symbol: config.nativeCurrency.symbol,
      decimals: config.nativeCurrency.decimals,
    },
    ...config.tokens.map((token) => ({
      id: token.address.toLowerCase(),
      kind: "erc20" as const,
      symbol: token.symbol,
      decimals: token.decimals,
      address: token.address,
    })),
  ];
}

export type BalanceChange = {
  group: "you" | "recipient";
  label: string;
  symbol: string;
  amount: string;
  direction: "out" | "in";
};

export type Simulation = {
  ok: boolean;
  chainId: number;
  chainName: string;
  assetSymbol: string;
  amountFormatted: string;
  /** Worst-case network fee = gas estimate x maxFeePerGas. */
  feeFormatted: string;
  feeSymbol: string;
  gas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string | null;
  /** Native balance after the worst case, when it could be read. */
  nativeAfterFormatted: string | null;
  changes: BalanceChange[];
  warnings: string[];
  errors: string[];
  recipientIsContract: boolean;
  /** The validated recipient, before any ERC-20 indirection. Null if invalid. */
  recipient: Address | null;
  checksumWarning: string | null;
  /**
   * The exact call that was dry-run. Signing replays these bytes rather than
   * rebuilding from the form, so what the user approved is what goes on chain.
   */
  call: { to: Address; value: string; data: Hex | null };
  simulatedAt: number;
};

export type SimulateInput = {
  chainKey: ChainKey;
  account: Address;
  to: string;
  asset: SendAsset;
  amount: string;
};

export function describeError(error: unknown): string {
  if (error instanceof BaseError) {
    const revert = error.walk(
      (cause) => cause instanceof ContractFunctionRevertedError,
    );
    if (revert instanceof ContractFunctionRevertedError) {
      const reason = revert.reason ?? revert.data?.errorName;
      if (reason) return reason;
    }
    return error.shortMessage || error.message.split("\n")[0];
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

export async function simulateSend(input: SimulateInput): Promise<Simulation> {
  const config = CHAINS[input.chainKey];
  const client = createPublicClient({
    chain: config.chain,
    transport: http(config.rpcUrl, { timeout: 15_000, retryCount: 1 }),
  });

  const warnings: string[] = [];
  const errors: string[] = [];
  let checksumWarning: string | null = null;

  const simulation: Simulation = {
    ok: false,
    chainId: config.chainId,
    chainName: config.name,
    assetSymbol: input.asset.symbol,
    amountFormatted: input.amount.trim(),
    feeFormatted: "—",
    feeSymbol: config.nativeCurrency.symbol,
    gas: "0",
    maxFeePerGas: "0",
    maxPriorityFeePerGas: null,
    nativeAfterFormatted: null,
    changes: [],
    warnings,
    errors,
    recipientIsContract: false,
    recipient: null,
    checksumWarning,
    call: { to: zeroAddress, value: "0", data: null },
    simulatedAt: Date.now(),
  };

  // ---- 1. Recipient --------------------------------------------------------
  const rawTo = input.to.trim();
  let recipient: Address | null = null;

  if (!rawTo) {
    errors.push("Enter a recipient address.");
  } else if (!isAddress(rawTo, { strict: false })) {
    errors.push(
      "That is not a valid EVM address. Expected 0x followed by 40 hex characters.",
    );
  } else {
    // isAddress is a type guard, so TS narrows `rawTo` to never past that check.
    // Keep a plain string for the casing work below.
    const candidate: string = rawTo;
    const allLower = candidate === candidate.toLowerCase();
    const allUpper = candidate === candidate.toUpperCase();
    // getAddress() does not validate casing, it just re-checksums whatever hex
    // it is given, so a mistyped mixed-case address would pass silently. Only
    // isAddress(strict) actually compares against the EIP-55 checksum.
    if (!allLower && !allUpper && !isAddress(candidate, { strict: true })) {
      // Mixed case with a broken checksum: almost always a typo or a truncated
      // copy. Keep going, but say so loudly and show the canonical form.
      checksumWarning = `This address has an invalid EIP-55 checksum. It is either mistyped or was altered in transit. The correctly checksummed form is ${getAddress(
        candidate.toLowerCase(),
      )} — verify it character by character before signing.`;
    }
    // Format is already guaranteed above, so this only normalises the casing.
    recipient = getAddress(candidate);
    if (recipient === zeroAddress) {
      warnings.push(
        "The recipient is the zero address. Anything sent there is burned.",
      );
    }
    if (recipient.toLowerCase() === input.account.toLowerCase()) {
      warnings.push("The recipient is your own address.");
    }
  }

  // Carried onto the result so the UI can show it next to the verdict.
  simulation.recipient = recipient;
  simulation.checksumWarning = checksumWarning;

  // ---- 2. Amount -----------------------------------------------------------
  let amountWei = 0n;
  const rawAmount = input.amount.trim().replace(",", ".");
  const decimalsEntered = /^\d*\.?\d+$/.test(rawAmount)
    ? (rawAmount.split(".")[1]?.length ?? 0)
    : 0;
  if (!rawAmount) {
    errors.push("Enter an amount.");
  } else if (decimalsEntered > input.asset.decimals) {
    // parseUnits rounds the excess precision off instead of complaining, which
    // would dry-run and sign an amount the user never typed. Refuse instead.
    errors.push(
      `"${input.amount}" has ${decimalsEntered} decimals but ${input.asset.symbol} only has ${input.asset.decimals}. Rounding would change the amount, so it is refused.`,
    );
  } else {
    try {
      amountWei = parseUnits(rawAmount, input.asset.decimals);
      if (amountWei <= 0n) {
        errors.push("The amount must be greater than zero.");
      }
    } catch {
      errors.push(
        `"${input.amount}" is not a valid amount. ${input.asset.symbol} has ${input.asset.decimals} decimals.`,
      );
    }
  }

  if (!recipient || errors.length > 0) {
    return { ...simulation, checksumWarning };
  }

  const callTarget: Address =
    input.asset.kind === "erc20" && input.asset.address
      ? input.asset.address
      : recipient;
  const callValue = input.asset.kind === "erc20" ? 0n : amountWei;
  const data: Hex | null =
    input.asset.kind === "erc20"
      ? encodeFunctionData({
          abi: erc20Abi,
          functionName: "transfer",
          args: [recipient, amountWei],
        })
      : null;

  simulation.call = {
    to: callTarget,
    value: callValue.toString(),
    data,
  };
  simulation.amountFormatted = formatAmount(
    amountWei,
    input.asset.decimals,
    8,
  );

  // ---- 3. Contract sanity + balances --------------------------------------
  const [recipientCode, targetCode, nativeBalance, assetBalance] =
    await Promise.all([
      client.getCode({ address: recipient }).catch(() => undefined),
      client.getCode({ address: callTarget }).catch(() => undefined),
      client.getBalance({ address: input.account }).catch(() => null),
      input.asset.kind === "erc20" && input.asset.address
        ? client
            .readContract({
              address: input.asset.address,
              abi: erc20Abi,
              functionName: "balanceOf",
              args: [input.account],
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

  simulation.recipientIsContract = Boolean(
    recipientCode && recipientCode !== "0x",
  );
  if (simulation.recipientIsContract) {
    warnings.push(
      "The recipient is a contract, not a wallet. Funds sent to a contract that cannot move them out are stuck.",
    );
  }
  if (input.asset.kind === "erc20" && (!targetCode || targetCode === "0x")) {
    errors.push(
      `There is no token contract at ${callTarget} on ${config.name}. Wrong chain or wrong address.`,
    );
  }

  // ---- 4. Dry run (eth_call) ---------------------------------------------
  try {
    const { data: returnData } = await client.call({
      account: input.account,
      to: callTarget,
      value: callValue,
      data: data ?? undefined,
    });

    if (input.asset.kind === "erc20" && returnData && returnData !== "0x") {
      const returned = decodeFunctionResult({
        abi: erc20Abi,
        functionName: "transfer",
        data: returnData,
      });
      if (returned === false) {
        warnings.push(
          "The token returned false for this transfer. It would not move any balance even though the transaction succeeds.",
        );
      }
    }
  } catch (error) {
    errors.push(`The transaction would fail: ${describeError(error)}`);
  }

  // ---- 5. Gas + fees ------------------------------------------------------
  let gas = 0n;
  let maxFeePerGas = 0n;
  let maxPriorityFeePerGas: bigint | null = null;

  try {
    gas = await client.estimateGas({
      account: input.account,
      to: callTarget,
      value: callValue,
      data: data ?? undefined,
    });
  } catch (error) {
    errors.push(`Gas estimation failed: ${describeError(error)}`);
  }

  try {
    const fees = await client.estimateFeesPerGas();
    maxFeePerGas = fees.maxFeePerGas ?? 0n;
    maxPriorityFeePerGas = fees.maxPriorityFeePerGas ?? null;
  } catch {
    warnings.push(
      "Could not read current gas prices. The fee shown may be out of date.",
    );
  }

  const fee = gas * maxFeePerGas;
  simulation.gas = gas.toString();
  simulation.maxFeePerGas = maxFeePerGas.toString();
  simulation.maxPriorityFeePerGas = maxPriorityFeePerGas?.toString() ?? null;
  simulation.feeFormatted = formatFee(fee);

  // ---- 6. Affordability ---------------------------------------------------
  const requiredNative = callValue + fee;
  if (nativeBalance === null) {
    warnings.push(
      `Could not read your ${config.nativeCurrency.symbol} balance, so affordability was not checked.`,
    );
  } else {
    simulation.nativeAfterFormatted = formatAmount(
      nativeBalance - requiredNative,
      config.nativeCurrency.decimals,
      8,
    );
    if (nativeBalance < requiredNative) {
      errors.push(
        input.asset.kind === "native"
          ? `Not enough ${config.nativeCurrency.symbol}: you need about ${formatAmount(
              requiredNative,
              config.nativeCurrency.decimals,
              8,
            )} (amount + worst-case fee), you hold ${formatAmount(
              nativeBalance,
              config.nativeCurrency.decimals,
              8,
            )}.`
          : `Not enough ${config.nativeCurrency.symbol} for the network fee. You need about ${formatFee(
              fee,
            )} ${config.nativeCurrency.symbol}, you hold ${formatAmount(
              nativeBalance,
              config.nativeCurrency.decimals,
              8,
            )}.`,
      );
    }
  }

  if (input.asset.kind === "erc20") {
    if (assetBalance === null) {
      warnings.push(`Could not read your ${input.asset.symbol} balance.`);
    } else if (assetBalance < amountWei) {
      errors.push(
        `Not enough ${input.asset.symbol}: you hold ${formatAmount(
          assetBalance,
          input.asset.decimals,
        )} and tried to send ${simulation.amountFormatted}.`,
      );
    }
  }

  // ---- 7. Balance changes -------------------------------------------------
  simulation.changes = [
    {
      group: "you",
      label: input.account,
      symbol: input.asset.symbol,
      amount: simulation.amountFormatted,
      direction: "out",
    },
    {
      group: "recipient",
      label: recipient,
      symbol: input.asset.symbol,
      amount: simulation.amountFormatted,
      direction: "in",
    },
  ];
  if (fee > 0n) {
    simulation.changes.push({
      group: "you",
      label: `Network fee, worst case — ${config.nativeCurrency.symbol}`,
      symbol: config.nativeCurrency.symbol,
      amount: formatFee(fee),
      direction: "out",
    });
  }

  simulation.ok = errors.length === 0;
  return simulation;
}

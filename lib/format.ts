import { formatUnits } from "viem";

/** Format a raw integer amount with at most `maxFraction` decimals, no trailing zeros. */
export function formatAmount(
  raw: bigint,
  decimals: number,
  maxFraction = 6,
): string {
  let text: string;
  try {
    text = formatUnits(raw, decimals);
  } catch {
    return "0";
  }
  const negative = text.startsWith("-");
  if (negative) text = text.slice(1);
  const [whole, fraction = ""] = text.split(".");
  const cut = fraction.slice(0, maxFraction).replace(/0+$/, "");
  const body = cut ? `${whole}.${cut}` : whole;
  return negative ? `-${body}` : body;
}

/** Network fees are tiny; keep more precision than a balance needs. */
export function formatFee(raw: bigint): string {
  if (raw > 0n && raw < 10_000_000_000n) return "<0.00000001";
  return formatAmount(raw, 18, 8);
}

export function shortAddress(address: string, chars = 4): string {
  if (!address) return "";
  if (address.length <= chars * 2 + 4) return address;
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`;
}

export function relativeTime(timestamp: number): string {
  if (!timestamp) return "";
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

import { NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import { fetchHyperliquidAccount } from "@/lib/hyperliquid";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address")?.trim();

  if (!address || !isAddress(address, { strict: false })) {
    return NextResponse.json({ error: "Invalid address" }, { status: 400 });
  }

  try {
    const account = await fetchHyperliquidAccount(getAddress(address));
    return NextResponse.json(account, {
      headers: { "cache-control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { error: "Could not reach the Hyperliquid info endpoint." },
      { status: 502 },
    );
  }
}

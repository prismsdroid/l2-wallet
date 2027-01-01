import { NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import { fetchPortfolio } from "@/lib/portfolio";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address")?.trim();

  if (!address || !isAddress(address, { strict: false })) {
    return NextResponse.json({ error: "Invalid address" }, { status: 400 });
  }

  try {
    const portfolio = await fetchPortfolio(getAddress(address));
    return NextResponse.json(portfolio, {
      headers: { "cache-control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { error: "Could not read balances right now." },
      { status: 502 },
    );
  }
}

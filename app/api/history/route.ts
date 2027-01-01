import { NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import { isChainKey } from "@/lib/chains";
import { fetchHistory } from "@/lib/history";
import type { HistoryResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const chain = params.get("chain") ?? "";
  const address = params.get("address")?.trim() ?? "";

  if (!isChainKey(chain)) {
    return NextResponse.json({ error: "Unknown chain" }, { status: 400 });
  }
  if (!isAddress(address, { strict: false })) {
    return NextResponse.json({ error: "Invalid address" }, { status: 400 });
  }

  try {
    const items = await fetchHistory(chain, getAddress(address));
    const body: HistoryResponse = { items };
    return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
  } catch {
    // History is enrichment, not a reason to blank the portfolio.
    const body: HistoryResponse = {
      items: [],
      error: "The history indexer is unreachable right now.",
    };
    return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
  }
}

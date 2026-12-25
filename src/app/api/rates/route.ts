import { NextResponse } from "next/server";
import { getLiveIdrxRate } from "@/lib/fx";

export async function GET() {
  const rate = await getLiveIdrxRate();
  return NextResponse.json(rate, {
    headers: {
      "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
    },
  });
}

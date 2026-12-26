"use client";

import { useEffect, useState } from "react";
import { DEFAULT_IDRX_PER_USD } from "@/lib/fx-format";

interface RatePayload {
  idrxPerUsd?: number;
  source?: "lifi" | "fallback";
}

let cachedClientRate: number | null = null;

export function useIdrxRate(enabled = true): {
  idrxPerUsd: number;
  isLive: boolean;
} {
  const [rate, setRate] = useState<number>(
    cachedClientRate ?? DEFAULT_IDRX_PER_USD
  );
  const [isLive, setIsLive] = useState<boolean>(cachedClientRate !== null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch("/api/rates");
        if (!res.ok) return;
        const data = (await res.json()) as RatePayload;
        if (
          !cancelled &&
          typeof data.idrxPerUsd === "number" &&
          Number.isFinite(data.idrxPerUsd) &&
          data.idrxPerUsd > 0
        ) {
          cachedClientRate = data.idrxPerUsd;
          setRate(data.idrxPerUsd);
          setIsLive(data.source === "lifi");
        }
      } catch {
        // Keep default reference rate silently.
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { idrxPerUsd: rate, isLive };
}

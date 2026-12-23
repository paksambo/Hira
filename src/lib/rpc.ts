import { createPublicClient, fallback, http, type PublicClient } from "viem";
import { arbitrum, base, bsc, mainnet, polygon } from "viem/chains";
import type { SupportedChainId } from "@/config/chains";

const VIEM_CHAINS = {
  1: mainnet,
  42161: arbitrum,
  56: bsc,
  8453: base,
  137: polygon,
} as const;

const clientCache = new Map<SupportedChainId, PublicClient>();

function parseRpcUrls(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function hasDedicatedRpc(chainId: SupportedChainId): boolean {
  return parseRpcUrls(process.env[`RPC_URL_${chainId}`]).length > 0;
}

export function getPublicClient(chainId: SupportedChainId): PublicClient {
  const cached = clientCache.get(chainId);
  if (cached) return cached;

  const rpcUrls = parseRpcUrls(process.env[`RPC_URL_${chainId}`]);
  const transport =
    rpcUrls.length > 1
      ? fallback([
          ...rpcUrls.map((url) => http(url, { timeout: 10_000 })),
          http(undefined, { timeout: 10_000 }),
        ])
      : http(rpcUrls[0] || undefined, { timeout: 10_000 });

  const client = createPublicClient({
    chain: VIEM_CHAINS[chainId],
    transport,
  }) as PublicClient;

  clientCache.set(chainId, client);
  return client;
}

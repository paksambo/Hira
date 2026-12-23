import { createPublicClient, http, type PublicClient } from "viem";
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

export function getPublicClient(chainId: SupportedChainId): PublicClient {
  const cached = clientCache.get(chainId);
  if (cached) return cached;

  const rpcOverride = process.env[`RPC_URL_${chainId}`]?.trim();
  const client = createPublicClient({
    chain: VIEM_CHAINS[chainId],
    transport: http(rpcOverride || undefined, { timeout: 10_000 }),
  }) as PublicClient;

  clientCache.set(chainId, client);
  return client;
}

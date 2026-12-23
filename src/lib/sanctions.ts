import { getAddress, isAddress } from "viem";
import type { SupportedChainId } from "@/config/chains";
import { getPublicClient } from "./rpc";

// Canonical Chainalysis Sanctions Oracle deployed identically across major EVM chains.
export const CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS =
  "0x40C57923924B5c5c5455c48D93317139ADDaC8fb" as const;

export const SANCTIONS_ORACLE_ABI = [
  {
    name: "isSanctioned",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "addr", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export type SanctionsReader = (address: `0x${string}`) => Promise<boolean>;

export interface SanctionsCheckResult {
  readonly allowed: boolean;
  readonly sanctionedAddresses: readonly `0x${string}`[];
  readonly reason?:
    | "INVALID_ADDRESS"
    | "SANCTIONED_ADDRESS"
    | "ORACLE_UNAVAILABLE";
  readonly invalidAddress?: string;
}

export interface SanctionsCheckOptions {
  readonly chainId?: SupportedChainId;
  readonly readIsSanctioned?: SanctionsReader;
}

async function defaultReadIsSanctioned(
  address: `0x${string}`,
  chainId: SupportedChainId
): Promise<boolean> {
  const client = getPublicClient(chainId);
  return client.readContract({
    address: CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS,
    abi: SANCTIONS_ORACLE_ABI,
    functionName: "isSanctioned",
    args: [address],
  });
}

export async function checkSanctions(
  addresses: string | readonly string[],
  options: SanctionsCheckOptions = {}
): Promise<SanctionsCheckResult> {
  const list = typeof addresses === "string" ? [addresses] : addresses;
  if (list.length === 0) {
    return { allowed: true, sanctionedAddresses: [] };
  }

  const uniqueNormalized = new Set<`0x${string}`>();
  for (const raw of list) {
    const trimmed = raw.trim();
    if (!isAddress(trimmed)) {
      return {
        allowed: false,
        sanctionedAddresses: [],
        reason: "INVALID_ADDRESS",
        invalidAddress: raw,
      };
    }
    uniqueNormalized.add(getAddress(trimmed));
  }

  const chainId = options.chainId ?? 1;
  const reader: SanctionsReader =
    options.readIsSanctioned ??
    ((addr) => defaultReadIsSanctioned(addr, chainId));

  try {
    const checks = await Promise.all(
      Array.from(uniqueNormalized).map(async (address) => ({
        address,
        sanctioned: await reader(address),
      }))
    );

    const sanctionedAddresses = checks
      .filter((entry) => entry.sanctioned)
      .map((entry) => entry.address);

    if (sanctionedAddresses.length > 0) {
      return {
        allowed: false,
        sanctionedAddresses,
        reason: "SANCTIONED_ADDRESS",
      };
    }

    return { allowed: true, sanctionedAddresses: [] };
  } catch {
    // Fail closed so RPC outages never silently bypass sanctions screening.
    return {
      allowed: false,
      sanctionedAddresses: [],
      reason: "ORACLE_UNAVAILABLE",
    };
  }
}

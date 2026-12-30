import { getAddress, isAddress } from "viem";
import type { EscrowChainId } from "./chains";

export const ESCROW_BPS_DENOMINATOR = 10_000;
export const ESCROW_MAX_PLATFORM_FEE_BPS = 300; // 3.0% immutable ceiling in HiraEscrowVault
export const ESCROW_MAX_ARBITER_FEE_BPS = 500; // 5.0% immutable ceiling in HiraEscrowVault
export const ESCROW_DEFAULT_PLATFORM_FEE_BPS = 50; // 0.5% on release, 0% on refund
export const ESCROW_DEFAULT_ARBITER_FEE_BPS = 200; // 2.0% only on arbiter escalation
export const ESCROW_MIN_REVIEW_WINDOW_SECONDS = 300; // 5 minutes (allows testnet verification)
export const ESCROW_MAX_REVIEW_WINDOW_SECONDS = 30 * 86_400; // 30 days
export const ESCROW_DEFAULT_REVIEW_WINDOW_SECONDS = 7 * 86_400; // 7 days
export const ESCROW_DEFAULT_DISPUTE_WINDOW_SECONDS = 5 * 86_400; // 5 days
export const ESCROW_ABANDONED_GRACE_SECONDS = 7 * 86_400; // 7 days
export const ESCROW_ARBITER_TIMEOUT_SECONDS = 60 * 86_400; // 60 days
export const ESCROW_DEFAULT_MAX_REVISIONS = 2;
export const ESCROW_MAX_REVISIONS_CAP = 5;
export const ESCROW_MAX_MILESTONES = 10;

export interface EscrowDeploymentConfig {
  readonly chainId: EscrowChainId;
  readonly vaultAddress: `0x${string}` | null;
  readonly lifiReceiverAddress: `0x${string}` | null;
  readonly defaultArbiterAddress: `0x${string}` | null;
}

function readOptionalAddress(raw: string | undefined): `0x${string}` | null {
  const trimmed = raw?.trim();
  if (!trimmed || !isAddress(trimmed)) return null;
  return getAddress(trimmed);
}

/**
 * Resolves the deterministic CREATE2 HiraEscrowVault & HiraEscrowLifiReceiver addresses
 * for a chain, falling back from per-chain env vars to shared CREATE2 env vars.
 */
export function getEscrowDeployment(
  chainId: EscrowChainId
): EscrowDeploymentConfig {
  const perChainVault =
    process.env[`NEXT_PUBLIC_ESCROW_VAULT_ADDRESS_${chainId}`];
  const sharedVault = process.env.NEXT_PUBLIC_ESCROW_VAULT_ADDRESS;

  const perChainReceiver =
    process.env[`NEXT_PUBLIC_ESCROW_LIFI_RECEIVER_${chainId}`];
  const sharedReceiver = process.env.NEXT_PUBLIC_ESCROW_LIFI_RECEIVER;

  const perChainArbiter =
    process.env[`NEXT_PUBLIC_ESCROW_ARBITER_ADDRESS_${chainId}`];
  const sharedArbiter = process.env.NEXT_PUBLIC_ESCROW_ARBITER_ADDRESS;

  return {
    chainId,
    vaultAddress:
      readOptionalAddress(perChainVault) ?? readOptionalAddress(sharedVault),
    lifiReceiverAddress:
      readOptionalAddress(perChainReceiver) ??
      readOptionalAddress(sharedReceiver),
    defaultArbiterAddress:
      readOptionalAddress(perChainArbiter) ??
      readOptionalAddress(sharedArbiter),
  };
}

export function isEscrowDeployedOnChain(chainId: EscrowChainId): boolean {
  return getEscrowDeployment(chainId).vaultAddress !== null;
}

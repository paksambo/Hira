import { isAddress } from "viem";

export function getConfiguredArbiterWallets(): readonly string[] {
  const rawList = [
    process.env.ESCROW_ARBITER_WALLETS ?? "",
    process.env.NEXT_PUBLIC_ESCROW_ARBITER_ADDRESS ?? "",
    process.env.NEXT_PUBLIC_ESCROW_ARBITER_ADDRESS_84532 ?? "",
    process.env.NEXT_PUBLIC_ESCROW_ARBITER_ADDRESS_8453 ?? "",
  ]
    .join(",")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0 && isAddress(item));

  return Array.from(new Set(rawList));
}

export function isConfiguredArbiterWallet(
  walletAddress: string | null | undefined
): boolean {
  if (!walletAddress) return false;
  const normalized = walletAddress.trim().toLowerCase();
  if (!normalized) return false;
  return getConfiguredArbiterWallets().includes(normalized);
}

export function isUserEscrowArbiter(
  userWallet: string | null | undefined,
  escrowArbiterAddress: string
): boolean {
  if (!userWallet) return false;
  const normalized = userWallet.trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized === escrowArbiterAddress.toLowerCase() ||
    isConfiguredArbiterWallet(normalized)
  );
}

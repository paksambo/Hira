export interface WalletCandidate {
  readonly address?: string;
  readonly type?: string;
  readonly walletClientType?: string;
  readonly chainType?: string;
}

export function findPrivyEmbeddedEvmAddress(
  connectedWallets: readonly WalletCandidate[] | undefined,
  linkedAccounts: readonly WalletCandidate[] | undefined
): string | null {
  if (connectedWallets) {
    for (const wallet of connectedWallets) {
      if (
        wallet.walletClientType === "privy" &&
        wallet.address &&
        wallet.address.startsWith("0x")
      ) {
        return wallet.address;
      }
    }
  }

  if (linkedAccounts) {
    for (const account of linkedAccounts) {
      if (
        account.type === "wallet" &&
        account.walletClientType === "privy" &&
        account.chainType === "ethereum" &&
        account.address &&
        account.address.startsWith("0x")
      ) {
        return account.address;
      }
    }
  }

  return null;
}

export function getNativeGasSymbol(chainId: number): string {
  switch (chainId) {
    case 56:
      return "BNB";
    case 137:
      return "POL";
    default:
      return "ETH";
  }
}

export function formatShortWallet(address: string): string {
  if (!address || address.length < 10) return "Wallet pending";
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

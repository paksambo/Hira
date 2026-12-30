export const SUPPORTED_CHAIN_IDS = [1, 42161, 56, 8453, 137] as const;
export const TESTNET_CHAIN_IDS = [84532] as const;

export type SupportedChainId = (typeof SUPPORTED_CHAIN_IDS)[number];
export type TestnetChainId = (typeof TESTNET_CHAIN_IDS)[number];
export type EscrowChainId = SupportedChainId | TestnetChainId;

export interface ChainConfig {
  readonly id: SupportedChainId;
  readonly name: string;
  readonly shortName: string;
  readonly explorerUrl: string;
  readonly isTestnet?: boolean;
}

export interface EscrowChainConfig {
  readonly id: EscrowChainId;
  readonly name: string;
  readonly shortName: string;
  readonly explorerUrl: string;
  readonly isTestnet?: boolean;
}

export const CHAINS: Record<SupportedChainId, ChainConfig> = {
  1: {
    id: 1,
    name: "Ethereum",
    shortName: "Ethereum",
    explorerUrl: "https://etherscan.io",
  },
  42161: {
    id: 42161,
    name: "Arbitrum One",
    shortName: "Arbitrum",
    explorerUrl: "https://arbiscan.io",
  },
  56: {
    id: 56,
    name: "BNB Smart Chain",
    shortName: "BSC",
    explorerUrl: "https://bscscan.com",
  },
  8453: {
    id: 8453,
    name: "Base",
    shortName: "Base",
    explorerUrl: "https://basescan.org",
  },
  137: {
    id: 137,
    name: "Polygon",
    shortName: "Polygon",
    explorerUrl: "https://polygonscan.com",
  },
};

export const TESTNET_CHAINS: Record<TestnetChainId, EscrowChainConfig> = {
  84532: {
    id: 84532,
    name: "Base Sepolia",
    shortName: "Base Sepolia",
    explorerUrl: "https://sepolia.basescan.org",
    isTestnet: true,
  },
};

export const ALL_ESCROW_CHAINS: Record<EscrowChainId, EscrowChainConfig> = {
  ...CHAINS,
  ...TESTNET_CHAINS,
};

export const CHAIN_LIST: readonly ChainConfig[] = SUPPORTED_CHAIN_IDS.map(
  (id) => CHAINS[id]
);

export function isTestnetsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_TESTNETS === "true";
}

export function getEscrowChainList(): readonly EscrowChainConfig[] {
  if (isTestnetsEnabled()) {
    return [TESTNET_CHAINS[84532], ...CHAIN_LIST];
  }
  return CHAIN_LIST;
}

export function isSupportedChainId(chainId: number): chainId is SupportedChainId {
  return Object.prototype.hasOwnProperty.call(CHAINS, chainId);
}

export function isSupportedEscrowChainId(
  chainId: number
): chainId is EscrowChainId {
  if (isSupportedChainId(chainId)) return true;
  if (
    isTestnetsEnabled() &&
    Object.prototype.hasOwnProperty.call(TESTNET_CHAINS, chainId)
  ) {
    return true;
  }
  return false;
}

export function getChainConfig(chainId: number): ChainConfig | undefined {
  if (!isSupportedChainId(chainId)) return undefined;
  return CHAINS[chainId];
}

export function getEscrowChainConfig(
  chainId: number
): EscrowChainConfig | undefined {
  if (isSupportedChainId(chainId)) return CHAINS[chainId];
  if (Object.prototype.hasOwnProperty.call(TESTNET_CHAINS, chainId)) {
    return TESTNET_CHAINS[chainId as TestnetChainId];
  }
  return undefined;
}

export function getExplorerTxUrl(chainId: EscrowChainId, txHash: string): string {
  return `${ALL_ESCROW_CHAINS[chainId].explorerUrl}/tx/${txHash}`;
}

export function getExplorerAddressUrl(
  chainId: EscrowChainId,
  address: string
): string {
  return `${ALL_ESCROW_CHAINS[chainId].explorerUrl}/address/${address}`;
}

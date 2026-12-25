export const SUPPORTED_CHAIN_IDS = [1, 42161, 56, 8453, 137] as const;

export type SupportedChainId = (typeof SUPPORTED_CHAIN_IDS)[number];

export interface ChainConfig {
  readonly id: SupportedChainId;
  readonly name: string;
  readonly shortName: string;
  readonly explorerUrl: string;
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

export const CHAIN_LIST: readonly ChainConfig[] = SUPPORTED_CHAIN_IDS.map(
  (id) => CHAINS[id]
);

export function isSupportedChainId(chainId: number): chainId is SupportedChainId {
  return Object.prototype.hasOwnProperty.call(CHAINS, chainId);
}

export function getChainConfig(chainId: number): ChainConfig | undefined {
  if (!isSupportedChainId(chainId)) return undefined;
  return CHAINS[chainId];
}

export function getExplorerTxUrl(chainId: SupportedChainId, txHash: string): string {
  return `${CHAINS[chainId].explorerUrl}/tx/${txHash}`;
}

export function getExplorerAddressUrl(
  chainId: SupportedChainId,
  address: string
): string {
  return `${CHAINS[chainId].explorerUrl}/address/${address}`;
}

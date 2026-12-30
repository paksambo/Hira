import {
  isSupportedChainId,
  isSupportedEscrowChainId,
  type EscrowChainId,
  type SupportedChainId,
} from "./chains";

export const SUPPORTED_TOKEN_SYMBOLS = ["USDC", "USDT", "DAI", "IDRX"] as const;

export type SupportedTokenSymbol = (typeof SUPPORTED_TOKEN_SYMBOLS)[number];
export type PeggedCurrency = "USD" | "IDR";

export interface TokenConfig {
  readonly chainId: SupportedChainId;
  readonly symbol: SupportedTokenSymbol;
  readonly name: string;
  readonly address: `0x${string}`;
  readonly decimals: number;
  readonly peggedCurrency: PeggedCurrency;
}

export interface EscrowTokenConfig {
  readonly chainId: EscrowChainId;
  readonly symbol: SupportedTokenSymbol;
  readonly name: string;
  readonly address: `0x${string}`;
  readonly decimals: number;
  readonly peggedCurrency: PeggedCurrency;
}

export const WHITELISTED_TOKENS: readonly TokenConfig[] = [
  // Ethereum (1)
  {
    chainId: 1,
    symbol: "USDC",
    name: "USD Coin",
    address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    decimals: 6,
    peggedCurrency: "USD",
  },
  {
    chainId: 1,
    symbol: "USDT",
    name: "Tether USD",
    address: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
    decimals: 6,
    peggedCurrency: "USD",
  },
  {
    chainId: 1,
    symbol: "DAI",
    name: "Dai Stablecoin",
    address: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
    decimals: 18,
    peggedCurrency: "USD",
  },

  // Arbitrum One (42161)
  {
    chainId: 42161,
    symbol: "USDC",
    name: "USD Coin",
    address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    decimals: 6,
    peggedCurrency: "USD",
  },
  {
    chainId: 42161,
    symbol: "USDT",
    name: "Tether USD",
    address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
    decimals: 6,
    peggedCurrency: "USD",
  },
  {
    chainId: 42161,
    symbol: "DAI",
    name: "Dai Stablecoin",
    address: "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1",
    decimals: 18,
    peggedCurrency: "USD",
  },

  // BNB Smart Chain (56)
  {
    chainId: 56,
    symbol: "USDC",
    name: "USD Coin",
    address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
    decimals: 18,
    peggedCurrency: "USD",
  },
  {
    chainId: 56,
    symbol: "USDT",
    name: "Tether USD",
    address: "0x55d398326f99059fF775485246999027B3197955",
    decimals: 18,
    peggedCurrency: "USD",
  },
  {
    chainId: 56,
    symbol: "DAI",
    name: "Dai Stablecoin",
    address: "0x1AF3F329e8BE154074D8769D1FFa4eE058B1DBc3",
    decimals: 18,
    peggedCurrency: "USD",
  },
  {
    chainId: 56,
    symbol: "IDRX",
    name: "IDRX",
    address: "0x649a2DA7B28E0D54c13D5eFf95d3A660652742cC",
    decimals: 0,
    peggedCurrency: "IDR",
  },

  // Base (8453)
  {
    chainId: 8453,
    symbol: "USDC",
    name: "USD Coin",
    address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    decimals: 6,
    peggedCurrency: "USD",
  },
  {
    chainId: 8453,
    symbol: "USDT",
    name: "Tether USD",
    address: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
    decimals: 6,
    peggedCurrency: "USD",
  },
  {
    chainId: 8453,
    symbol: "DAI",
    name: "Dai Stablecoin",
    address: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb",
    decimals: 18,
    peggedCurrency: "USD",
  },
  {
    chainId: 8453,
    symbol: "IDRX",
    name: "IDRX",
    address: "0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22",
    decimals: 2,
    peggedCurrency: "IDR",
  },

  // Polygon (137)
  {
    chainId: 137,
    symbol: "USDC",
    name: "USD Coin",
    address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
    decimals: 6,
    peggedCurrency: "USD",
  },
  {
    chainId: 137,
    symbol: "USDT",
    name: "Tether USD",
    address: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F",
    decimals: 6,
    peggedCurrency: "USD",
  },
  {
    chainId: 137,
    symbol: "DAI",
    name: "Dai Stablecoin",
    address: "0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063",
    decimals: 18,
    peggedCurrency: "USD",
  },
  {
    chainId: 137,
    symbol: "IDRX",
    name: "IDRX",
    address: "0x649a2DA7B28E0D54c13D5eFf95d3A660652742cC",
    decimals: 0,
    peggedCurrency: "IDR",
  },
];

export const TESTNET_WHITELISTED_TOKENS: readonly EscrowTokenConfig[] = [
  // Base Sepolia (84532) — Official Circle Testnet USDC
  {
    chainId: 84532,
    symbol: "USDC",
    name: "USD Coin (Base Sepolia)",
    address: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    decimals: 6,
    peggedCurrency: "USD",
  },
];

const TOKEN_BY_KEY = new Map<string, TokenConfig>(
  WHITELISTED_TOKENS.map((t) => [`${t.chainId}:${t.address.toLowerCase()}`, t])
);

const TOKEN_BY_SYMBOL = new Map<string, TokenConfig>(
  WHITELISTED_TOKENS.map((t) => [`${t.chainId}:${t.symbol}`, t])
);

const ESCROW_TOKEN_BY_KEY = new Map<string, EscrowTokenConfig>(
  [...WHITELISTED_TOKENS, ...TESTNET_WHITELISTED_TOKENS].map((t) => [
    `${t.chainId}:${t.address.toLowerCase()}`,
    t,
  ])
);

const ESCROW_TOKEN_BY_SYMBOL = new Map<string, EscrowTokenConfig>(
  [...WHITELISTED_TOKENS, ...TESTNET_WHITELISTED_TOKENS].map((t) => [
    `${t.chainId}:${t.symbol}`,
    t,
  ])
);

export function getTokensForChain(chainId: number): readonly TokenConfig[] {
  if (!isSupportedChainId(chainId)) return [];
  return WHITELISTED_TOKENS.filter((t) => t.chainId === chainId);
}

export function getEscrowTokensForChain(
  chainId: number
): readonly EscrowTokenConfig[] {
  if (!isSupportedEscrowChainId(chainId)) return [];
  return [...WHITELISTED_TOKENS, ...TESTNET_WHITELISTED_TOKENS].filter(
    (t) => t.chainId === chainId
  );
}

export function getTokenByAddress(
  chainId: number,
  address: string
): TokenConfig | undefined {
  if (!isSupportedChainId(chainId)) return undefined;
  return TOKEN_BY_KEY.get(`${chainId}:${address.toLowerCase()}`);
}

export function getEscrowTokenByAddress(
  chainId: number,
  address: string
): EscrowTokenConfig | undefined {
  if (!isSupportedEscrowChainId(chainId)) return undefined;
  return ESCROW_TOKEN_BY_KEY.get(`${chainId}:${address.toLowerCase()}`);
}

export function getTokenBySymbol(
  chainId: number,
  symbol: string
): TokenConfig | undefined {
  if (!isSupportedChainId(chainId)) return undefined;
  return TOKEN_BY_SYMBOL.get(`${chainId}:${symbol.toUpperCase()}`);
}

export function getEscrowTokenBySymbol(
  chainId: number,
  symbol: string
): EscrowTokenConfig | undefined {
  if (!isSupportedEscrowChainId(chainId)) return undefined;
  return ESCROW_TOKEN_BY_SYMBOL.get(`${chainId}:${symbol.toUpperCase()}`);
}

export function isWhitelistedToken(chainId: number, address: string): boolean {
  return getTokenByAddress(chainId, address) !== undefined;
}

export function isRegionalToken(
  tokenOrSymbol: Pick<TokenConfig, "peggedCurrency"> | string
): boolean {
  if (typeof tokenOrSymbol === "string") {
    return tokenOrSymbol.toUpperCase() === "IDRX";
  }
  return tokenOrSymbol.peggedCurrency !== "USD";
}

export function formatTokenOptionLabel(token: EscrowTokenConfig): string {
  if (token.peggedCurrency === "IDR") {
    return `${token.symbol} (IDR - Indonesia)`;
  }
  return `${token.symbol} (USD)`;
}

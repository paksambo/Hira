"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { PrivyProvider, usePrivy } from "@privy-io/react-auth";
import { createConfig, WagmiProvider } from "@privy-io/wagmi";
import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { http } from "viem";
import { arbitrum, base, baseSepolia, bsc, mainnet, polygon } from "viem/chains";
import {
  PrivyConfiguredContext,
  PrivySessionContext,
  type PrivySessionState,
  WalletAuthStatusContext,
} from "@/components/providers/privy-context";

const ENABLE_TESTNETS = process.env.NEXT_PUBLIC_ENABLE_TESTNETS === "true";

const wagmiConfig = createConfig({
  chains: ENABLE_TESTNETS
    ? [mainnet, arbitrum, bsc, base, polygon, baseSepolia]
    : [mainnet, arbitrum, bsc, base, polygon],
  transports: {
    [mainnet.id]: http(),
    [arbitrum.id]: http(),
    [bsc.id]: http(),
    [base.id]: http(),
    [polygon.id]: http(),
    [baseSepolia.id]: http(),
  },
});

function PrivySessionBridge({
  onSessionChange,
  children,
}: {
  onSessionChange?: (session: PrivySessionState) => void;
  children: React.ReactNode;
}) {
  const { ready, authenticated, getAccessToken } = usePrivy();
  const getAccessTokenRef = useRef(getAccessToken);

  useEffect(() => {
    getAccessTokenRef.current = getAccessToken;
  }, [getAccessToken]);

  const stableGetAccessToken = useCallback(
    () => getAccessTokenRef.current(),
    []
  );

  const session = useMemo<PrivySessionState>(
    () => ({
      ready,
      authenticated,
      getAccessToken: stableGetAccessToken,
    }),
    [ready, authenticated, stableGetAccessToken]
  );

  useEffect(() => {
    onSessionChange?.(session);
  }, [onSessionChange, session]);

  return (
    <PrivySessionContext.Provider value={session}>
      {children}
    </PrivySessionContext.Provider>
  );
}

export interface WalletAuthProviderProps {
  privyAppId: string;
  queryClient: QueryClient;
  onSessionChange?: (session: PrivySessionState) => void;
  children: React.ReactNode;
}

export default function WalletAuthProvider({
  privyAppId,
  queryClient,
  onSessionChange,
  children,
}: WalletAuthProviderProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <WalletAuthStatusContext.Provider value="ready">
      <PrivyConfiguredContext.Provider value={true}>
        <PrivyProvider
          appId={privyAppId}
          config={{
            loginMethods: ["wallet", "google", "email"],
            defaultChain: ENABLE_TESTNETS ? baseSepolia : base,
            supportedChains: ENABLE_TESTNETS
              ? [mainnet, arbitrum, bsc, base, polygon, baseSepolia]
              : [mainnet, arbitrum, bsc, base, polygon],
            embeddedWallets: {
              ethereum: {
                createOnLogin: "users-without-wallets",
              },
            },
            appearance: {
              theme: isDark ? "dark" : "light",
              accentColor: isDark ? "#10B981" : "#047857",
              logo: isDark
                ? "/brand/hira-logo-dark.svg"
                : "/brand/hira-logo-light.svg",
              walletChainType: "ethereum-only",
            },
          }}
        >
          <PrivySessionBridge onSessionChange={onSessionChange}>
            {children === null ? null : (
              <QueryClientProvider client={queryClient}>
                <WagmiProvider config={wagmiConfig}>{children}</WagmiProvider>
              </QueryClientProvider>
            )}
          </PrivySessionBridge>
        </PrivyProvider>
      </PrivyConfiguredContext.Provider>
    </WalletAuthStatusContext.Provider>
  );
}

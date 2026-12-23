"use client";

import { PrivyProvider } from "@privy-io/react-auth";
import { createConfig, WagmiProvider } from "@privy-io/wagmi";
import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { http } from "viem";
import { arbitrum, base, bsc, mainnet, polygon } from "viem/chains";
import { PrivyConfiguredContext } from "@/components/providers/privy-context";

const wagmiConfig = createConfig({
  chains: [mainnet, arbitrum, bsc, base, polygon],
  transports: {
    [mainnet.id]: http(),
    [arbitrum.id]: http(),
    [bsc.id]: http(),
    [base.id]: http(),
    [polygon.id]: http(),
  },
});

export interface WalletAuthProviderProps {
  privyAppId: string;
  queryClient: QueryClient;
  children: React.ReactNode;
}

export default function WalletAuthProvider({
  privyAppId,
  queryClient,
  children,
}: WalletAuthProviderProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <PrivyConfiguredContext.Provider value={true}>
      <PrivyProvider
        appId={privyAppId}
        config={{
          loginMethods: ["wallet", "google", "email"],
          defaultChain: base,
          supportedChains: [mainnet, arbitrum, bsc, base, polygon],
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
        <QueryClientProvider client={queryClient}>
          <WagmiProvider config={wagmiConfig}>{children}</WagmiProvider>
        </QueryClientProvider>
      </PrivyProvider>
    </PrivyConfiguredContext.Provider>
  );
}

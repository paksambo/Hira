"use client";

import { createContext, useContext, useState } from "react";
import { usePathname } from "next/navigation";
import { PrivyProvider } from "@privy-io/react-auth";
import { createConfig, WagmiProvider } from "@privy-io/wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http } from "viem";
import { arbitrum, base, bsc, mainnet, polygon } from "viem/chains";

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

const PrivyConfiguredContext = createContext(false);

export function usePrivyConfigured(): boolean {
  return useContext(PrivyConfiguredContext);
}

export function Providers({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  const privyAppId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
  // Defer Privy/WalletConnect initialization off the public landing page (/)
  // to avoid pre-consent third-party telemetry on initial marketing visits.
  const shouldMountWalletAuth = Boolean(privyAppId) && pathname !== "/";

  if (!shouldMountWalletAuth || !privyAppId) {
    return (
      <PrivyConfiguredContext.Provider value={false}>
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      </PrivyConfiguredContext.Provider>
    );
  }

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
            theme: "light",
            accentColor: "#059669",
            logo: "/brand/hira-logo-light.svg",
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

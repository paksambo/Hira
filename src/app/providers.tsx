"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import {
  PrivyConfiguredContext,
  usePrivyConfigured,
} from "@/components/providers/privy-context";

export { usePrivyConfigured };

const WalletAuthProvider = dynamic(
  () => import("@/components/providers/wallet-auth-provider"),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--hira-canvas)] text-sm text-[var(--hira-ink-secondary)]">
        Loading workspace...
      </div>
    ),
  }
);

function AppProviders({ children }: { children: React.ReactNode }) {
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
  // Defer wallet-auth chunk loading off the public landing page (/)
  // to keep `/` lightweight and avoid pre-consent third-party telemetry.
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
    <WalletAuthProvider privyAppId={privyAppId} queryClient={queryClient}>
      {children}
    </WalletAuthProvider>
  );
}

export function Providers({
  children,
  nonce,
}: {
  children: React.ReactNode;
  nonce?: string;
}) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      nonce={nonce}
    >
      <AppProviders>{children}</AppProviders>
    </ThemeProvider>
  );
}

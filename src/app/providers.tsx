"use client";

import { type ComponentType, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import {
  DEFAULT_LOADING_SESSION,
  DEFAULT_UNCONFIGURED_SESSION,
  PrivyConfiguredContext,
  PrivySessionContext,
  type PrivySessionState,
  usePrivyConfigured,
  usePrivySession,
  useWalletAuthStatus,
  WalletAuthStatusContext,
} from "@/components/providers/privy-context";
import type { WalletAuthProviderProps } from "@/components/providers/wallet-auth-provider";

export {
  usePrivyConfigured,
  usePrivySession,
  useWalletAuthStatus,
};

function isStaticPublicRoute(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/agent-spec" ||
    pathname === "/help" ||
    pathname === "/terms" ||
    pathname === "/privacy" ||
    pathname === "/tg" ||
    pathname.startsWith("/tg/")
  );
}

function isPublicBrowseRoute(pathname: string): boolean {
  return (
    pathname === "/opportunities" ||
    (pathname.startsWith("/opportunities/") && pathname !== "/opportunities/new")
  );
}

function AppProviders({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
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

  const [WalletAuthComponent, setWalletAuthComponent] =
    useState<ComponentType<WalletAuthProviderProps> | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [browseSession, setBrowseSession] = useState<PrivySessionState>(
    DEFAULT_LOADING_SESSION
  );

  const privyAppId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
  const staticPublic = isStaticPublicRoute(pathname);
  const publicBrowse = isPublicBrowseRoute(pathname);
  const shouldLoadWalletAuth = Boolean(privyAppId) && !staticPublic;

  useEffect(() => {
    if (!shouldLoadWalletAuth || WalletAuthComponent || loadFailed) return;
    let cancelled = false;
    import("@/components/providers/wallet-auth-provider")
      .then((mod) => {
        if (!cancelled) {
          setWalletAuthComponent(() => mod.default);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadFailed(true);
          setBrowseSession(DEFAULT_UNCONFIGURED_SESSION);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [shouldLoadWalletAuth, WalletAuthComponent, loadFailed]);

  // Static public routes (/, /agent-spec, /tg): zero wallet-auth bundle loaded.
  if (!shouldLoadWalletAuth || !privyAppId || loadFailed) {
    return (
      <WalletAuthStatusContext.Provider value="unconfigured">
        <PrivyConfiguredContext.Provider value={false}>
          <PrivySessionContext.Provider value={DEFAULT_UNCONFIGURED_SESSION}>
            <QueryClientProvider client={queryClient}>
              {children}
            </QueryClientProvider>
          </PrivySessionContext.Provider>
        </PrivyConfiguredContext.Provider>
      </WalletAuthStatusContext.Provider>
    );
  }

  // Public browse routes (/opportunities, /opportunities/[id]): render SSR & client
  // children directly without remounting while Privy hydrates in a sibling bridge.
  if (publicBrowse) {
    return (
      <WalletAuthStatusContext.Provider
        value={WalletAuthComponent ? "ready" : "loading"}
      >
        <PrivyConfiguredContext.Provider value={false}>
          <PrivySessionContext.Provider value={browseSession}>
            <QueryClientProvider client={queryClient}>
              {children}
            </QueryClientProvider>
          </PrivySessionContext.Provider>
        </PrivyConfiguredContext.Provider>
        {WalletAuthComponent ? (
          <WalletAuthComponent
            privyAppId={privyAppId}
            queryClient={queryClient}
            onSessionChange={setBrowseSession}
          >
            {null}
          </WalletAuthComponent>
        ) : null}
      </WalletAuthStatusContext.Provider>
    );
  }

  // Auth, checkout, onboarding, and workspace routes: stream SSR shell immediately
  // while WalletAuthProvider chunk loads on the client, then mount wallet-auth providers.
  if (!WalletAuthComponent) {
    return (
      <WalletAuthStatusContext.Provider value="loading">
        <PrivyConfiguredContext.Provider value={false}>
          <PrivySessionContext.Provider value={DEFAULT_LOADING_SESSION}>
            <QueryClientProvider client={queryClient}>
              {children}
            </QueryClientProvider>
          </PrivySessionContext.Provider>
        </PrivyConfiguredContext.Provider>
      </WalletAuthStatusContext.Provider>
    );
  }

  return (
    <WalletAuthComponent privyAppId={privyAppId} queryClient={queryClient}>
      {children}
    </WalletAuthComponent>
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

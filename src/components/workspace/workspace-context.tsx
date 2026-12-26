"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  useExportWallet,
  useFundWallet,
  usePrivy,
  useWallets,
} from "@privy-io/react-auth";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { arbitrum, base, bsc, mainnet, polygon } from "viem/chains";
import { useWalletAuthStatus } from "@/app/providers";
import { Button } from "@/components/ui/button";
import { PublicFooter } from "@/components/ui/public-footer";
import { SkipLink } from "@/components/ui/skip-link";
import { isSupportedChainId, type SupportedChainId } from "@/config/chains";
import type { UserMode } from "@/db/schema";
import {
  findPrivyEmbeddedEvmAddress,
  type WalletCandidate,
} from "@/lib/privy-wallet";

const VIEM_CHAIN_BY_ID = {
  1: mainnet,
  42161: arbitrum,
  56: bsc,
  8453: base,
  137: polygon,
} as const;

export interface PublicUser {
  id: string;
  walletAddress: string;
  displayName: string | null;
  defaultMode: UserMode;
  onboardingCompleted: boolean;
  defaultPayoutChainId: number | null;
  defaultPayoutToken: string | null;
  email: string | null;
  telegramHandle: string | null;
  telegramConnected: boolean;
  createdAt: string | Date;
}

export interface WorkspaceContextValue {
  user: PublicUser;
  activeMode: UserMode;
  setActiveMode: (mode: UserMode) => void;
  refreshUser: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
  logout: () => Promise<void>;
  embeddedWalletAddress: string | null;
  isEmbeddedWallet: boolean;
  depositOpen: boolean;
  depositChainId: SupportedChainId;
  depositAddress: string | null;
  openDeposit: (chainId?: SupportedChainId, targetAddress?: string) => void;
  closeDeposit: () => void;
  openTopUp: (chainId?: SupportedChainId, targetAddress?: string) => Promise<void>;
  toppingUp: boolean;
  exportPrivateKey: () => Promise<void>;
  exportingKey: boolean;
  walletActionError: string | null;
  clearWalletActionError: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
const MODE_STORAGE_KEY = "hira_workspace_mode";

function readStoredMode(): UserMode | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(MODE_STORAGE_KEY);
    return raw === "TALENT" || raw === "COMPANY" ? raw : null;
  } catch {
    return null;
  }
}

function writeStoredMode(mode: UserMode): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

function WorkspaceProviderInner({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { ready, authenticated, user: privyUser, getAccessToken, logout } = usePrivy();
  const { wallets } = useWallets();
  const { exportWallet } = useExportWallet();
  const { fundWallet } = useFundWallet();

  const [user, setUser] = useState<PublicUser | null>(null);
  const [activeMode, setActiveModeState] = useState<UserMode>("TALENT");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [depositChainId, setDepositChainId] = useState<SupportedChainId>(8453);
  const [depositAddress, setDepositAddress] = useState<string | null>(null);
  const [toppingUp, setToppingUp] = useState(false);
  const [exportingKey, setExportingKey] = useState(false);
  const [walletActionError, setWalletActionError] = useState<string | null>(null);
  const modeInitializedRef = useRef(false);

  const embeddedWalletAddress = useMemo(
    () =>
      findPrivyEmbeddedEvmAddress(
        wallets as unknown as WalletCandidate[],
        privyUser?.linkedAccounts as unknown as WalletCandidate[] | undefined
      ),
    [wallets, privyUser]
  );

  const isEmbeddedWallet = embeddedWalletAddress !== null;

  const loadUser = useCallback(async () => {
    setError(null);
    const token = await getAccessToken();
    if (!token) {
      const target = pathname || "/dashboard";
      router.replace(`/auth?returnTo=${encodeURIComponent(target)}`);
      return;
    }

    const res = await fetch("/api/me", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });

    if (res.status === 401) {
      const target = pathname || "/dashboard";
      router.replace(`/auth?returnTo=${encodeURIComponent(target)}`);
      return;
    }

    const data = (await res.json()) as {
      user?: PublicUser;
      error?: string;
    };

    if (!res.ok || !data.user) {
      throw new Error(data.error ?? "Unable to load your workspace profile.");
    }

    if (!data.user.onboardingCompleted) {
      router.replace("/onboarding");
      return;
    }

    setUser(data.user);
    if (
      data.user.defaultPayoutChainId &&
      isSupportedChainId(data.user.defaultPayoutChainId)
    ) {
      setDepositChainId(data.user.defaultPayoutChainId);
    }
    if (!modeInitializedRef.current) {
      const stored = readStoredMode();
      setActiveModeState(stored ?? data.user.defaultMode);
      modeInitializedRef.current = true;
    }
  }, [getAccessToken, pathname, router]);

  useEffect(() => {
    if (!ready) return;
    if (!authenticated) {
      const target = pathname || "/dashboard";
      router.replace(`/auth?returnTo=${encodeURIComponent(target)}`);
      return;
    }

    let cancelled = false;
    async function init() {
      setLoading(true);
      try {
        await loadUser();
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load your workspace profile."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, [ready, authenticated, loadUser, pathname, router]);

  const setActiveMode = useCallback((mode: UserMode) => {
    setActiveModeState(mode);
    writeStoredMode(mode);
  }, []);

  const refreshUser = useCallback(async () => {
    await loadUser();
  }, [loadUser]);

  const handleLogout = useCallback(async () => {
    await logout();
    router.replace("/auth");
  }, [logout, router]);

  const openDeposit = useCallback(
    (chainId?: SupportedChainId, targetAddress?: string) => {
      setWalletActionError(null);
      setDepositAddress(targetAddress ?? null);
      if (chainId) {
        setDepositChainId(chainId);
      } else if (
        user?.defaultPayoutChainId &&
        isSupportedChainId(user.defaultPayoutChainId)
      ) {
        setDepositChainId(user.defaultPayoutChainId);
      }
      setDepositOpen(true);
    },
    [user?.defaultPayoutChainId]
  );

  const closeDeposit = useCallback(() => {
    setDepositOpen(false);
  }, []);

  const clearWalletActionError = useCallback(() => {
    setWalletActionError(null);
  }, []);

  const openTopUp = useCallback(
    async (chainId?: SupportedChainId, targetAddress?: string) => {
      const resolvedAddress =
        targetAddress ?? depositAddress ?? embeddedWalletAddress ?? user?.walletAddress;
      if (!resolvedAddress) {
        setWalletActionError("Connect or create a wallet before topping up.");
        return;
      }

      const resolvedChain: SupportedChainId =
        chainId ??
        (user?.defaultPayoutChainId &&
        isSupportedChainId(user.defaultPayoutChainId)
          ? user.defaultPayoutChainId
          : 8453);

      setWalletActionError(null);
      setDepositOpen(false);
      setToppingUp(true);
      try {
        await fundWallet({
          address: resolvedAddress,
          options: {
            chain: VIEM_CHAIN_BY_ID[resolvedChain],
          },
        });
      } catch (err) {
        setWalletActionError(
          err instanceof Error && err.message
            ? err.message
            : "Card and on-ramp top up is unavailable right now. Use Deposit to send directly to your wallet address."
        );
      } finally {
        setToppingUp(false);
      }
    },
    [
      depositAddress,
      embeddedWalletAddress,
      user?.walletAddress,
      user?.defaultPayoutChainId,
      fundWallet,
    ]
  );

  const exportPrivateKey = useCallback(async () => {
    if (!embeddedWalletAddress) {
      setWalletActionError(
        "Private key export is only available for your built-in Hira wallet. External wallets manage keys directly in their own app."
      );
      return;
    }

    setWalletActionError(null);
    setExportingKey(true);
    try {
      await exportWallet({ address: embeddedWalletAddress });
    } catch (err) {
      setWalletActionError(
        err instanceof Error
          ? err.message
          : "Unable to open secure key export right now."
      );
    } finally {
      setExportingKey(false);
    }
  }, [embeddedWalletAddress, exportWallet]);

  const value = useMemo<WorkspaceContextValue | null>(() => {
    if (!user) return null;
    return {
      user,
      activeMode,
      setActiveMode,
      refreshUser,
      getAccessToken,
      logout: handleLogout,
      embeddedWalletAddress,
      isEmbeddedWallet,
      depositOpen,
      depositChainId,
      depositAddress,
      openDeposit,
      closeDeposit,
      openTopUp,
      toppingUp,
      exportPrivateKey,
      exportingKey,
      walletActionError,
      clearWalletActionError,
    };
  }, [
    user,
    activeMode,
    setActiveMode,
    refreshUser,
    getAccessToken,
    handleLogout,
    embeddedWalletAddress,
    isEmbeddedWallet,
    depositOpen,
    depositChainId,
    depositAddress,
    openDeposit,
    closeDeposit,
    openTopUp,
    toppingUp,
    exportPrivateKey,
    exportingKey,
    walletActionError,
    clearWalletActionError,
  ]);

  if (loading) {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)]">
        <SkipLink />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex flex-1 items-center justify-center"
        >
          <div className="flex items-center gap-2 text-sm text-[var(--hira-ink-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--hira-accent)]" aria-hidden="true" />
            <span>Loading workspace...</span>
          </div>
        </main>
        <PublicFooter maxWidth="6xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)]">
        <SkipLink />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex flex-1 items-center justify-center px-4"
        >
          <div className="hira-card w-full max-w-md rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
            <div className="flex items-start gap-2.5 text-sm text-[var(--hira-status-error-fg)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Workspace could not load</p>
                <p className="mt-1 text-[var(--hira-ink-secondary)]">{error}</p>
              </div>
            </div>
            <Button
              variant="primary"
              size="sm"
              className="mt-4"
              onClick={() => {
                setLoading(true);
                void loadUser()
                  .catch((err) =>
                    setError(
                      err instanceof Error
                        ? err.message
                        : "Unable to load your workspace profile."
                    )
                  )
                  .finally(() => setLoading(false));
              }}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </Button>
          </div>
        </main>
        <PublicFooter maxWidth="6xl" />
      </div>
    );
  }

  if (!value) {
    return null;
  }

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const walletAuthStatus = useWalletAuthStatus();

  if (walletAuthStatus === "loading") {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)]">
        <SkipLink />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex flex-1 items-center justify-center px-4"
        >
          <div className="flex items-center gap-2.5 text-sm text-[var(--hira-ink-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading workspace...</span>
          </div>
        </main>
      </div>
    );
  }

  if (walletAuthStatus === "unconfigured") {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)]">
        <SkipLink />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex flex-1 items-center justify-center px-4"
        >
          <div className="hira-card max-w-md rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 text-sm text-[var(--hira-ink-secondary)]">
            {process.env.NODE_ENV === "production" ? (
              "Workspace sign-in is temporarily unavailable. Refresh the page or try again shortly."
            ) : (
              <>
                Sign in requires Privy credentials in{" "}
                <code className="font-mono text-xs">.env.local</code>.
              </>
            )}
          </div>
        </main>
        <PublicFooter maxWidth="6xl" />
      </div>
    );
  }

  return <WorkspaceProviderInner>{children}</WorkspaceProviderInner>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used within a WorkspaceProvider.");
  }
  return ctx;
}

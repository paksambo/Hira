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
  usePrivy,
  useWallets,
} from "@privy-io/react-auth";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { usePrivyConfigured } from "@/app/providers";
import { Button } from "@/components/ui/button";
import { PublicFooter } from "@/components/ui/public-footer";
import { SkipLink } from "@/components/ui/skip-link";
import type { UserMode } from "@/db/schema";
import {
  findPrivyEmbeddedEvmAddress,
  type WalletCandidate,
} from "@/lib/privy-wallet";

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
  openDeposit: () => void;
  closeDeposit: () => void;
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

  const [user, setUser] = useState<PublicUser | null>(null);
  const [activeMode, setActiveModeState] = useState<UserMode>("TALENT");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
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

  const openDeposit = useCallback(() => {
    setWalletActionError(null);
    setDepositOpen(true);
  }, []);

  const closeDeposit = useCallback(() => {
    setDepositOpen(false);
  }, []);

  const clearWalletActionError = useCallback(() => {
    setWalletActionError(null);
  }, []);

  const exportPrivateKey = useCallback(async () => {
    if (!embeddedWalletAddress) {
      setWalletActionError(
        "Private key backup is only available for Privy embedded wallets. External wallets manage keys directly in their own app."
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
          : "Unable to open Privy key backup modal right now."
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
      openDeposit,
      closeDeposit,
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
    openDeposit,
    closeDeposit,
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
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading workspace...</span>
          </div>
        </main>
        <PublicFooter maxWidth="5xl" />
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
          <div className="w-full max-w-md rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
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
        <PublicFooter maxWidth="5xl" />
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
  const privyConfigured = usePrivyConfigured();

  if (!privyConfigured) {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)]">
        <SkipLink />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex flex-1 items-center justify-center px-4"
        >
          <div className="max-w-md rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 text-sm text-[var(--hira-ink-secondary)]">
            Sign in requires Privy credentials in{" "}
            <code className="font-mono text-xs">.env.local</code>.
          </div>
        </main>
        <PublicFooter maxWidth="5xl" />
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

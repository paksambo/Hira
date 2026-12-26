"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import {
  AlertCircle,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { useWalletAuthStatus } from "@/app/providers";
import { Button } from "@/components/ui/button";
import { HiraLogo } from "@/components/ui/hira-logo";
import { PublicFooter } from "@/components/ui/public-footer";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";

function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <header className="border-b border-[var(--hira-border)] bg-[var(--hira-surface)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <Link
            href="/"
            aria-label="Hira home"
            className="inline-flex min-h-11 items-center"
          >
            <HiraLogo size={28} priority />
          </Link>
          <nav aria-label="Primary" className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/opportunities"
              className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] px-3 text-sm font-medium text-[var(--hira-ink-secondary)] transition-colors hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
            >
              Opportunities
            </Link>
            <ThemeToggle variant="compact" />
          </nav>
        </div>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 flex-col items-center justify-center px-4 py-12"
      >
        <div className="hira-card w-full max-w-[440px] rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8">
          {children}
        </div>
      </main>
      <PublicFooter maxWidth="6xl" />
    </div>
  );
}

function AuthInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = searchParams.get("returnTo");

  const { ready, authenticated, login, logout, getAccessToken } = usePrivy();
  const [routing, setRouting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const syncAndRoute = useCallback(async () => {
    setRouting(true);
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        throw new Error("We could not start your session. Try signing in again.");
      }
      const query = returnTo
        ? `?returnTo=${encodeURIComponent(returnTo)}`
        : "";
      const res = await fetch(`/api/me${query}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = (await res.json()) as {
        redirectTo?: string;
        error?: string;
      };

      if (!res.ok || !data.redirectTo) {
        throw new Error(data.error ?? "Unable to load your workspace.");
      }

      if (mountedRef.current) {
        router.replace(data.redirectTo);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong while signing in."
        );
        setRouting(false);
      }
    }
  }, [getAccessToken, returnTo, router]);

  useEffect(() => {
    if (!ready || !authenticated) return;
    void syncAndRoute();
  }, [ready, authenticated, syncAndRoute]);

  async function handleSignOut() {
    setSigningOut(true);
    setError(null);
    try {
      await logout();
    } catch {
      if (mountedRef.current) {
        setError("Unable to sign out right now. Refresh the page and try again.");
      }
    } finally {
      if (mountedRef.current) {
        setSigningOut(false);
      }
    }
  }

  const busy = !ready || routing || signingOut;
  const showSessionRecovery = ready && authenticated && Boolean(error);

  return (
    <AuthShell>
      <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)]">
        <HiraLogo size={26} variant="icon" />
      </div>
      <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)]">
        Sign in to Hira
      </h1>
      <p className="mt-2 text-sm text-[var(--hira-ink-secondary)]">
        One workspace for global remote work and non-custodial stablecoin payouts.
      </p>

      {error ? (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3.5 py-3 text-sm text-[var(--hira-status-error-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="mt-6 space-y-3">
        {showSessionRecovery ? (
          <>
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              disabled={busy}
              onClick={() => void syncAndRoute()}
            >
              {routing ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              )}
              {routing ? "Retrying sign-in..." : "Retry"}
            </Button>

            <Button
              variant="outline"
              size="lg"
              className="w-full"
              disabled={busy}
              onClick={() => void handleSignOut()}
            >
              {signingOut ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="h-4 w-4" aria-hidden="true" />
              )}
              {signingOut ? "Signing out..." : "Sign out"}
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              disabled={busy}
              onClick={() => {
                setError(null);
                login({ loginMethods: ["google", "email"] });
              }}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Mail className="h-4 w-4" aria-hidden="true" />
              )}
              {routing
                ? "Opening your workspace..."
                : "Continue with Google or email"}
            </Button>

            <p className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 py-2 text-xs leading-relaxed text-[var(--hira-ink-secondary)]">
              Google or email automatically creates a built-in non-custodial wallet, with no browser extension needed.
            </p>

            <Button
              variant="outline"
              size="lg"
              className="w-full"
              disabled={busy}
              onClick={() => {
                setError(null);
                login({ loginMethods: ["wallet"] });
              }}
            >
              <Wallet className="h-4 w-4" aria-hidden="true" />
              Continue with external wallet
            </Button>
          </>
        )}
      </div>

      <div className="mt-6 space-y-2 border-t border-[var(--hira-border)] pt-5 text-xs leading-relaxed text-[var(--hira-ink-muted)]">
        <p className="flex items-start gap-2">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-accent)]"
            aria-hidden="true"
          />
          <span>
            New accounts choose a workspace mode and default payout preference
            before opening the dashboard. Returning accounts sign straight into
            their workspace.
          </span>
        </p>
        <p className="pl-6">
          By continuing, you agree to Hira&apos;s{" "}
          <Link href="/terms" className="text-[var(--hira-ink-secondary)] underline hover:text-[var(--hira-ink)]">
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="text-[var(--hira-ink-secondary)] underline hover:text-[var(--hira-ink)]">
            Privacy Policy
          </Link>
          . Need an overview? Read the{" "}
          <Link href="/help" className="text-[var(--hira-ink-secondary)] underline hover:text-[var(--hira-ink)]">
            Help guide
          </Link>
          .
        </p>
      </div>
    </AuthShell>
  );
}

function UnconfiguredNotice() {
  return (
    <AuthShell>
      <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)]">
        <HiraLogo size={26} variant="icon" />
      </div>
      <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)]">
        Sign in to Hira
      </h1>
      <div
        role="alert"
        className="mt-5 flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-pending-border)] bg-[var(--hira-status-pending-bg)] px-3.5 py-3 text-sm text-[var(--hira-status-pending-fg)]"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {process.env.NODE_ENV === "production" ? (
            "Wallet sign-in is temporarily unavailable. Refresh the page or try again shortly."
          ) : (
            <>
              Set <code className="font-mono text-xs">NEXT_PUBLIC_PRIVY_APP_ID</code>{" "}
              and <code className="font-mono text-xs">PRIVY_APP_SECRET</code> in{" "}
              <code className="font-mono text-xs">.env.local</code> to enable sign-in.
            </>
          )}
        </span>
      </div>
    </AuthShell>
  );
}

function AuthLoadingShell() {
  return (
    <AuthShell>
      <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)]">
        <HiraLogo size={26} variant="icon" />
      </div>
      <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)]">
        Sign in to Hira
      </h1>
      <p className="mt-2 text-sm text-[var(--hira-ink-secondary)]">
        One workspace for global remote work and non-custodial stablecoin payouts.
      </p>
      <div className="mt-6 space-y-3">
        <Button variant="primary" size="lg" className="w-full" disabled>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Continue with wallet
        </Button>
        <Button variant="outline" size="lg" className="w-full" disabled>
          <Mail className="h-4 w-4" aria-hidden="true" />
          Continue with Google or email
        </Button>
      </div>
      <div className="mt-6 space-y-2 border-t border-[var(--hira-border)] pt-5 text-xs leading-relaxed text-[var(--hira-ink-muted)]">
        <p className="flex items-start gap-2">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-accent)]"
            aria-hidden="true"
          />
          <span>
            New accounts choose a workspace mode and default payout preference
            before opening the dashboard. Returning accounts sign straight into
            their workspace.
          </span>
        </p>
        <p className="pl-6">
          By continuing, you agree to Hira&apos;s{" "}
          <Link href="/terms" className="text-[var(--hira-ink-secondary)] underline hover:text-[var(--hira-ink)]">
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="text-[var(--hira-ink-secondary)] underline hover:text-[var(--hira-ink)]">
            Privacy Policy
          </Link>
          . Need an overview? Read the{" "}
          <Link href="/help" className="text-[var(--hira-ink-secondary)] underline hover:text-[var(--hira-ink)]">
            Help guide
          </Link>
          .
        </p>
      </div>
    </AuthShell>
  );
}

export default function AuthPage() {
  const walletAuthStatus = useWalletAuthStatus();

  if (walletAuthStatus === "unconfigured") {
    return <UnconfiguredNotice />;
  }

  if (walletAuthStatus === "loading") {
    return <AuthLoadingShell />;
  }

  return (
    <Suspense
      fallback={
        <AuthShell>
          <div className="flex items-center gap-2 text-sm text-[var(--hira-ink-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading sign-in...</span>
          </div>
        </AuthShell>
      }
    >
      <AuthInner />
    </Suspense>
  );
}

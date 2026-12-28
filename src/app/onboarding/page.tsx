"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  Building2,
  Loader2,
  LogOut,
} from "lucide-react";
import { useWalletAuthStatus } from "@/app/providers";
import { Button } from "@/components/ui/button";
import { HiraLogo } from "@/components/ui/hira-logo";
import { Input } from "@/components/ui/input";
import { PublicFooter } from "@/components/ui/public-footer";
import { Select } from "@/components/ui/select";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { TokenIcon } from "@/components/ui/token-icon";
import { CHAIN_LIST, type SupportedChainId } from "@/config/chains";
import {
  formatTokenOptionLabel,
  getTokensForChain,
  type SupportedTokenSymbol,
} from "@/config/tokens";
import type { UserMode } from "@/db/schema";
import { onboardingSchema } from "@/lib/onboarding-schema";
import { cn } from "@/lib/utils";

interface FieldErrors {
  displayName?: string;
  email?: string;
  telegramHandle?: string;
  defaultPayoutChainId?: string;
  defaultPayoutToken?: string;
}

function OnboardingShell({
  children,
  onSignOut,
  signingOut = false,
}: {
  children: React.ReactNode;
  onSignOut?: () => void;
  signingOut?: boolean;
}) {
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
          <div className="flex items-center gap-2 sm:gap-3">
            <ThemeToggle variant="compact" className="min-h-11" />
            {onSignOut ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={signingOut}
                onClick={onSignOut}
                className="min-h-11"
              >
                {signingOut ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                )}
                {signingOut ? "Signing out..." : "Sign out"}
              </Button>
            ) : null}
          </div>
        </div>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 flex-col items-center justify-center px-4 py-12"
      >
        <div className="hira-card w-full max-w-[520px] rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8">
          {children}
        </div>
      </main>
      <PublicFooter maxWidth="6xl" />
    </div>
  );
}

function OnboardingInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = searchParams.get("returnTo");

  const { ready, authenticated, getAccessToken, logout } = usePrivy();

  const [checkingProfile, setCheckingProfile] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [defaultMode, setDefaultMode] = useState<UserMode>("TALENT");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [telegramHandle, setTelegramHandle] = useState("");
  const [payoutChainId, setPayoutChainId] = useState<SupportedChainId>(8453);
  const [payoutToken, setPayoutToken] = useState<SupportedTokenSymbol>("USDC");

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const displayNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const telegramRef = useRef<HTMLInputElement>(null);
  const formErrorRef = useRef<HTMLDivElement>(null);

  const availableTokens = getTokensForChain(payoutChainId);

  useEffect(() => {
    if (!ready) return;
    if (!authenticated) {
      const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : "";
      router.replace(`/auth${query}`);
      return;
    }

    let cancelled = false;
    async function loadProfile() {
      try {
        const token = await getAccessToken();
        if (!token) {
          router.replace("/auth");
          return;
        }
        const query = returnTo
          ? `?returnTo=${encodeURIComponent(returnTo)}`
          : "";
        const res = await fetch(`/api/me${query}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });

        if (res.status === 401) {
          router.replace("/auth");
          return;
        }

        const data = (await res.json()) as {
          user?: {
            onboardingCompleted: boolean;
            displayName: string | null;
            email: string | null;
            telegramHandle: string | null;
            defaultMode: UserMode;
          };
          redirectTo?: string;
        };

        if (!cancelled && data.user) {
          if (data.user.onboardingCompleted && data.redirectTo) {
            router.replace(data.redirectTo);
            return;
          }
          if (data.user.displayName) setDisplayName(data.user.displayName);
          if (data.user.email) setEmail(data.user.email);
          if (data.user.telegramHandle) setTelegramHandle(data.user.telegramHandle);
          setDefaultMode(data.user.defaultMode);
        }
      } finally {
        if (!cancelled) setCheckingProfile(false);
      }
    }

    void loadProfile();
    return () => {
      cancelled = true;
    };
  }, [ready, authenticated, getAccessToken, returnTo, router]);

  function buildPayload() {
    return {
      defaultMode,
      displayName,
      email,
      telegramHandle,
      defaultPayoutChainId: defaultMode === "TALENT" ? payoutChainId : null,
      defaultPayoutToken: defaultMode === "TALENT" ? payoutToken : null,
    };
  }

  function validateField(field: keyof FieldErrors) {
    const parsed = onboardingSchema.safeParse(buildPayload());
    if (parsed.success) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
      return;
    }
    const flattened = parsed.error.flatten().fieldErrors;
    const message = flattened[field]?.[0];
    setFieldErrors((prev) => ({ ...prev, [field]: message }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsed = onboardingSchema.safeParse(buildPayload());
    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      const nextErrors: FieldErrors = {
        displayName: flattened.displayName?.[0],
        email: flattened.email?.[0],
        telegramHandle: flattened.telegramHandle?.[0],
        defaultPayoutChainId: flattened.defaultPayoutChainId?.[0],
        defaultPayoutToken: flattened.defaultPayoutToken?.[0],
      };
      setFieldErrors(nextErrors);

      if (nextErrors.displayName) displayNameRef.current?.focus();
      else if (nextErrors.email) emailRef.current?.focus();
      else if (nextErrors.telegramHandle) telegramRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        router.replace("/auth");
        return;
      }

      const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : "";
      const res = await fetch(`/api/onboarding${query}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(buildPayload()),
      });

      const data = (await res.json()) as {
        redirectTo?: string;
        error?: string;
        fieldErrors?: Record<string, string[] | undefined>;
      };

      if (!res.ok || !data.redirectTo) {
        if (data.fieldErrors) {
          setFieldErrors({
            displayName: data.fieldErrors.displayName?.[0],
            email: data.fieldErrors.email?.[0],
            telegramHandle: data.fieldErrors.telegramHandle?.[0],
            defaultPayoutChainId: data.fieldErrors.defaultPayoutChainId?.[0],
            defaultPayoutToken: data.fieldErrors.defaultPayoutToken?.[0],
          });
        }
        setFormError(data.error ?? "Unable to save your profile.");
        setSubmitting(false);
        requestAnimationFrame(() => formErrorRef.current?.focus());
        return;
      }

      router.replace(data.redirectTo);
    } catch {
      setFormError("Network error while saving profile. Please try again.");
      setSubmitting(false);
      requestAnimationFrame(() => formErrorRef.current?.focus());
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    setFormError(null);
    try {
      await logout();
      router.replace("/auth");
    } catch {
      setFormError("Unable to sign out right now. Refresh the page and try again.");
      setSigningOut(false);
    }
  }

  if (checkingProfile) {
    return (
      <OnboardingShell onSignOut={() => void handleSignOut()} signingOut={signingOut}>
        <div className="flex items-center gap-2 text-sm text-[var(--hira-ink-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Preparing your workspace...</span>
        </div>
      </OnboardingShell>
    );
  }

  return (
    <OnboardingShell onSignOut={() => void handleSignOut()} signingOut={signingOut}>
      <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)]">
        Set up your Hira workspace
      </h1>
      <p className="mt-1.5 text-sm text-[var(--hira-ink-secondary)]">
        Pick your starting mode and profile details. You can switch between
        Talent and Company anytime.
      </p>

      {formError ? (
        <div
          ref={formErrorRef}
          tabIndex={-1}
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3.5 py-3 text-sm text-[var(--hira-status-error-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
        <fieldset>
          <legend className="text-sm font-medium text-[var(--hira-ink)]">
            How will you start using Hira?
          </legend>
          <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label
              htmlFor="mode-talent"
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]",
                defaultMode === "TALENT"
                  ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                  : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[var(--hira-border-hover)]"
              )}
            >
              <input
                id="mode-talent"
                type="radio"
                name="defaultMode"
                value="TALENT"
                checked={defaultMode === "TALENT"}
                onChange={() => setDefaultMode("TALENT")}
                className="mt-1 h-4 w-4 shrink-0"
              />
              <span>
                <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--hira-ink)]">
                  <Briefcase className="h-4 w-4" aria-hidden="true" />
                  Talent
                </span>
                <span className="mt-0.5 block text-xs text-[var(--hira-ink-secondary)]">
                  Find global roles and send stablecoin invoices.
                </span>
              </span>
            </label>

            <label
              htmlFor="mode-company"
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]",
                defaultMode === "COMPANY"
                  ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                  : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[var(--hira-border-hover)]"
              )}
            >
              <input
                id="mode-company"
                type="radio"
                name="defaultMode"
                value="COMPANY"
                checked={defaultMode === "COMPANY"}
                onChange={() => setDefaultMode("COMPANY")}
                className="mt-1 h-4 w-4 shrink-0"
              />
              <span>
                <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--hira-ink)]">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                  Company
                </span>
                <span className="mt-0.5 block text-xs text-[var(--hira-ink-secondary)]">
                  Post bounties or contracts and settle payouts.
                </span>
              </span>
            </label>
          </div>
        </fieldset>

        <div>
          <label
            htmlFor="display-name"
            className="block text-sm font-medium text-[var(--hira-ink)]"
          >
            {defaultMode === "COMPANY" ? "Company or team name" : "Display name"}{" "}
            <span className="text-[var(--hira-danger-text)]" aria-hidden="true">
              *
            </span>
          </label>
          <Input
            ref={displayNameRef}
            id="display-name"
            name="displayName"
            type="text"
            required
            minLength={2}
            maxLength={80}
            autoComplete={defaultMode === "COMPANY" ? "organization" : "name"}
            enterKeyHint="next"
            placeholder={
              defaultMode === "COMPANY"
                ? "Your company or team name"
                : "Your display name"
            }
            value={displayName}
            aria-invalid={fieldErrors.displayName ? "true" : "false"}
            aria-describedby={
              fieldErrors.displayName ? "display-name-error" : undefined
            }
            onChange={(e) => {
              setDisplayName(e.target.value);
              if (fieldErrors.displayName) {
                setFieldErrors((prev) => ({ ...prev, displayName: undefined }));
              }
            }}
            onBlur={() => validateField("displayName")}
            className="mt-1.5"
          />
          {fieldErrors.displayName ? (
            <p
              id="display-name-error"
              className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
            >
              {fieldErrors.displayName}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="email"
              className="block text-sm font-medium text-[var(--hira-ink)]"
            >
              Email <span className="font-normal text-[var(--hira-ink-muted)]">(optional)</span>
            </label>
            <Input
              ref={emailRef}
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              spellCheck={false}
              enterKeyHint="next"
              placeholder="you@domain.com"
              value={email}
              aria-invalid={fieldErrors.email ? "true" : "false"}
              aria-describedby={fieldErrors.email ? "email-error" : undefined}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) {
                  setFieldErrors((prev) => ({ ...prev, email: undefined }));
                }
              }}
              onBlur={() => validateField("email")}
              className="mt-1.5"
            />
            {fieldErrors.email ? (
              <p
                id="email-error"
                className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
              >
                {fieldErrors.email}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="telegram-handle"
              className="block text-sm font-medium text-[var(--hira-ink)]"
            >
              Telegram <span className="font-normal text-[var(--hira-ink-muted)]">(optional)</span>
            </label>
            <Input
              ref={telegramRef}
              id="telegram-handle"
              name="telegramHandle"
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint={defaultMode === "TALENT" ? "next" : "done"}
              placeholder="@handle"
              value={telegramHandle}
              aria-invalid={fieldErrors.telegramHandle ? "true" : "false"}
              aria-describedby={
                fieldErrors.telegramHandle ? "telegram-error" : undefined
              }
              onChange={(e) => {
                setTelegramHandle(e.target.value);
                if (fieldErrors.telegramHandle) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    telegramHandle: undefined,
                  }));
                }
              }}
              onBlur={() => validateField("telegramHandle")}
              className="mt-1.5"
            />
            {fieldErrors.telegramHandle ? (
              <p
                id="telegram-error"
                className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
              >
                {fieldErrors.telegramHandle}
              </p>
            ) : null}
          </div>
        </div>

        {defaultMode === "TALENT" ? (
          <fieldset className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
            <legend className="px-1 text-xs font-medium text-[var(--hira-ink-secondary)]">
              Default payout preference
            </legend>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="payout-network"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Network
                </label>
                <Select
                  id="payout-network"
                  name="defaultPayoutChainId"
                  value={payoutChainId}
                  onChange={(e) => {
                    const nextChainId = Number(e.target.value) as SupportedChainId;
                    setPayoutChainId(nextChainId);
                    const nextTokens = getTokensForChain(nextChainId);
                    if (!nextTokens.some((t) => t.symbol === payoutToken)) {
                      setPayoutToken(nextTokens[0]?.symbol ?? "USDC");
                    }
                  }}
                  className="mt-1.5"
                >
                  {CHAIN_LIST.map((chain) => (
                    <option key={chain.id} value={chain.id}>
                      {chain.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label
                  htmlFor="payout-asset"
                  className="block text-xs font-medium text-[var(--hira-ink)]"
                >
                  Settlement asset
                </label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                    <TokenIcon symbol={payoutToken} size={18} />
                  </span>
                  <Select
                    id="payout-asset"
                    name="defaultPayoutToken"
                    value={payoutToken}
                    onChange={(e) =>
                      setPayoutToken(e.target.value as SupportedTokenSymbol)
                    }
                    className="pl-9"
                  >
                    {availableTokens.map((token) => (
                      <option key={token.symbol} value={token.symbol}>
                        {formatTokenOptionLabel(token)}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            </div>
          </fieldset>
        ) : null}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={submitting}
          className="w-full"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Saving workspace...
            </>
          ) : (
            <>
              Continue to dashboard
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </Button>
      </form>
    </OnboardingShell>
  );
}

export default function OnboardingPage() {
  const walletAuthStatus = useWalletAuthStatus();

  if (walletAuthStatus === "loading") {
    return (
      <OnboardingShell>
        <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)]">
          Set up your Hira workspace
        </h1>
        <div className="mt-4 flex items-center gap-2 text-sm text-[var(--hira-ink-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Checking your session...</span>
        </div>
      </OnboardingShell>
    );
  }

  if (walletAuthStatus === "unconfigured") {
    return (
      <OnboardingShell>
        <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)]">
          Set up your Hira workspace
        </h1>
        <p className="mt-2 text-sm text-[var(--hira-ink-secondary)]">
          {process.env.NODE_ENV === "production" ? (
            "Workspace setup is temporarily unavailable. Refresh the page or try signing in again shortly."
          ) : (
            <>
              Configure Privy credentials in{" "}
              <code className="font-mono text-xs">.env.local</code> and sign in via{" "}
              <Link href="/auth" className="underline">
                /auth
              </Link>{" "}
              first.
            </>
          )}
        </p>
      </OnboardingShell>
    );
  }

  return (
    <Suspense
      fallback={
        <OnboardingShell>
          <div className="flex items-center gap-2 text-sm text-[var(--hira-ink-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading onboarding...</span>
          </div>
        </OnboardingShell>
      }
    >
      <OnboardingInner />
    </Suspense>
  );
}

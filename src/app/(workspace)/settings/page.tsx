"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Bot,
  Briefcase,
  Building2,
  CheckCircle2,
  Loader2,
  MessageSquare,
  User as UserIcon,
  Wallet,
} from "lucide-react";
import { SettingsAgentKeysTab } from "@/components/settings/agent-keys-tab";
import { SettingsTelegramTab } from "@/components/settings/telegram-tab";
import { SettingsWalletTab } from "@/components/settings/wallet-tab";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { TokenIcon } from "@/components/ui/token-icon";
import { useWorkspace } from "@/components/workspace/workspace-context";
import {
  CHAIN_LIST,
  getChainConfig,
  isSupportedChainId,
  type SupportedChainId,
} from "@/config/chains";
import {
  formatTokenOptionLabel,
  getTokensForChain,
  type SupportedTokenSymbol,
} from "@/config/tokens";
import type { UserMode } from "@/db/schema";
import { onboardingSchema } from "@/lib/onboarding-schema";
import { cn } from "@/lib/utils";

type SettingsTab = "profile" | "wallet" | "telegram" | "agent";

const TAB_ITEMS: ReadonlyArray<{
  id: SettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "profile", label: "Profile & payout", icon: UserIcon },
  { id: "wallet", label: "Wallet & security", icon: Wallet },
  { id: "telegram", label: "Telegram alerts", icon: MessageSquare },
  { id: "agent", label: "AI agent", icon: Bot },
];

function parseTabParam(raw: string | null): SettingsTab {
  if (raw === "wallet") return "wallet";
  if (raw === "telegram") return "telegram";
  if (raw === "agent") return "agent";
  return "profile";
}

function SettingsInner() {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const {
    user,
    setActiveMode,
    refreshUser,
    getAccessToken,
    embeddedWalletAddress,
    isEmbeddedWallet,
    openDeposit,
    openTopUp,
    toppingUp,
    exportPrivateKey,
    exportingKey,
    walletActionError,
    clearWalletActionError,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    parseTabParam(tabParam)
  );
  const tabRefs = useRef<Record<SettingsTab, HTMLButtonElement | null>>({
    profile: null,
    wallet: null,
    telegram: null,
    agent: null,
  });

  useEffect(() => {
    if (tabParam) {
      setActiveTab(parseTabParam(tabParam));
    }
  }, [tabParam]);

  // Profile form state
  const [displayName, setDisplayName] = useState(user.displayName ?? "");
  const [defaultMode, setDefaultMode] = useState<UserMode>(user.defaultMode);
  const [email, setEmail] = useState(user.email ?? "");
  const [telegramHandle, setTelegramHandle] = useState(
    user.telegramHandle ?? ""
  );
  const [payoutChainId, setPayoutChainId] = useState<SupportedChainId>(
    (user.defaultPayoutChainId as SupportedChainId | null) ?? 8453
  );
  const [payoutToken, setPayoutToken] = useState<SupportedTokenSymbol>(
    (user.defaultPayoutToken as SupportedTokenSymbol | null) ?? "USDC"
  );
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileFieldErrors, setProfileFieldErrors] = useState<{
    displayName?: string;
    email?: string;
    telegramHandle?: string;
  }>({});

  const profileErrorRef = useRef<HTMLDivElement>(null);
  const displayNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const telegramRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDisplayName(user.displayName ?? "");
    setDefaultMode(user.defaultMode);
    setEmail(user.email ?? "");
    setTelegramHandle(user.telegramHandle ?? "");
    if (user.defaultPayoutChainId) {
      setPayoutChainId(user.defaultPayoutChainId as SupportedChainId);
    }
    if (user.defaultPayoutToken) {
      setPayoutToken(user.defaultPayoutToken as SupportedTokenSymbol);
    }
  }, [user]);

  const availableTokens = getTokensForChain(payoutChainId);

  async function handleSaveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileNotice(null);
    setProfileError(null);

    const parsed = onboardingSchema.safeParse({
      defaultMode,
      displayName,
      email,
      telegramHandle,
      defaultPayoutChainId: payoutChainId,
      defaultPayoutToken: payoutToken,
    });

    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      const nextFieldErrors = {
        displayName: flattened.displayName?.[0],
        email: flattened.email?.[0],
        telegramHandle: flattened.telegramHandle?.[0],
      };
      setProfileFieldErrors(nextFieldErrors);
      if (nextFieldErrors.displayName) displayNameRef.current?.focus();
      else if (nextFieldErrors.email) emailRef.current?.focus();
      else if (nextFieldErrors.telegramHandle) telegramRef.current?.focus();
      return;
    }

    setProfileFieldErrors({});
    setProfileSaving(true);

    try {
      const token = await getAccessToken();
      if (!token) {
        setProfileError("Your session expired. Please sign in again.");
        requestAnimationFrame(() => profileErrorRef.current?.focus());
        return;
      }

      const res = await fetch("/api/settings/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          displayName,
          defaultMode,
          email,
          telegramHandle,
          defaultPayoutChainId: payoutChainId,
          defaultPayoutToken: payoutToken,
        }),
      });

      const data = (await res.json()) as {
        error?: string;
        fieldErrors?: Record<string, string[] | undefined>;
      };

      if (!res.ok) {
        if (data.fieldErrors) {
          const serverErrors = {
            displayName: data.fieldErrors.displayName?.[0],
            email: data.fieldErrors.email?.[0],
            telegramHandle: data.fieldErrors.telegramHandle?.[0],
          };
          setProfileFieldErrors(serverErrors);
          if (serverErrors.displayName) displayNameRef.current?.focus();
          else if (serverErrors.email) emailRef.current?.focus();
          else if (serverErrors.telegramHandle) telegramRef.current?.focus();
        }
        const firstFieldError = data.fieldErrors
          ? Object.values(data.fieldErrors).flat().find(Boolean)
          : undefined;
        setProfileError(
          firstFieldError ?? data.error ?? "Unable to save profile settings."
        );
        if (!data.fieldErrors) {
          requestAnimationFrame(() => profileErrorRef.current?.focus());
        }
        return;
      }

      setActiveMode(defaultMode);
      await refreshUser();
      setProfileNotice("Profile and default payout settings saved.");
    } catch {
      setProfileError("Network error while saving settings. Please try again.");
      requestAnimationFrame(() => profileErrorRef.current?.focus());
    } finally {
      setProfileSaving(false);
    }
  }

  function handleTabKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % TAB_ITEMS.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + TAB_ITEMS.length) % TAB_ITEMS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TAB_ITEMS.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      const target = TAB_ITEMS[nextIndex]!;
      setActiveTab(target.id);
      tabRefs.current[target.id]?.focus();
    }
  }

  const activeWalletAddress = embeddedWalletAddress ?? user.walletAddress;
  const explorerChainId: SupportedChainId =
    user.defaultPayoutChainId && isSupportedChainId(user.defaultPayoutChainId)
      ? user.defaultPayoutChainId
      : 8453;

  return (
    <div className="space-y-6">
      <header className="space-y-1.5">
        <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)] sm:text-3xl">
          Workspace settings
        </h1>
        <p className="max-w-2xl text-sm text-[var(--hira-ink-secondary)]">
          Manage your profile defaults, wallet security, Telegram notifications,
          and read-and-draft AI agent keys.
        </p>
      </header>

      {/* Single-row accessible tablist */}
      <div
        role="tablist"
        aria-label="Workspace settings sections"
        className="flex flex-nowrap gap-1 overflow-x-auto border-b border-[var(--hira-border)]"
      >
        {TAB_ITEMS.map((tab, index) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
              className={cn(
                "relative flex min-h-11 shrink-0 items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer",
                selected
                  ? "text-[var(--hira-ink)] after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-[var(--hira-ink)]"
                  : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id="panel-profile"
        aria-labelledby="tab-profile"
        hidden={activeTab !== "profile"}
      >
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
          <div className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-8">
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            Profile &amp; default payout
          </h2>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            These defaults pre-fill new invoices and set your starting workspace
            mode.
          </p>

          {profileError ? (
            <div
              ref={profileErrorRef}
              tabIndex={-1}
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3.5 py-3 text-sm text-[var(--hira-status-error-fg)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{profileError}</span>
            </div>
          ) : null}

          {profileNotice ? (
            <div
              role="status"
              className="mt-4 flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-3.5 py-3 text-sm text-[var(--hira-status-paid-fg)]"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{profileNotice}</span>
            </div>
          ) : null}

          <form onSubmit={handleSaveProfile} noValidate className="mt-6 space-y-5">
            <fieldset>
              <legend className="text-sm font-medium text-[var(--hira-ink)]">
                Default workspace mode
              </legend>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label
                  htmlFor="settings-mode-talent"
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]",
                    defaultMode === "TALENT"
                      ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                      : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[var(--hira-border-hover)]"
                  )}
                >
                  <input
                    id="settings-mode-talent"
                    type="radio"
                    name="defaultMode"
                    value="TALENT"
                    checked={defaultMode === "TALENT"}
                    onChange={() => setDefaultMode("TALENT")}
                    className="h-4 w-4"
                  />
                  <Briefcase className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="text-sm font-medium text-[var(--hira-ink)]">
                    Talent
                  </span>
                </label>

                <label
                  htmlFor="settings-mode-company"
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]",
                    defaultMode === "COMPANY"
                      ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)]"
                      : "border-[var(--hira-border)] bg-[var(--hira-surface)] hover:border-[var(--hira-border-hover)]"
                  )}
                >
                  <input
                    id="settings-mode-company"
                    type="radio"
                    name="defaultMode"
                    value="COMPANY"
                    checked={defaultMode === "COMPANY"}
                    onChange={() => setDefaultMode("COMPANY")}
                    className="h-4 w-4"
                  />
                  <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="text-sm font-medium text-[var(--hira-ink)]">
                    Company
                  </span>
                </label>
              </div>
            </fieldset>

            <div>
              <label
                htmlFor="settings-display-name"
                className="block text-sm font-medium text-[var(--hira-ink)]"
              >
                Display name
              </label>
              <Input
                ref={displayNameRef}
                id="settings-display-name"
                type="text"
                required
                minLength={2}
                maxLength={80}
                autoComplete={defaultMode === "COMPANY" ? "organization" : "name"}
                value={displayName}
                aria-invalid={profileFieldErrors.displayName ? "true" : "false"}
                aria-describedby={
                  profileFieldErrors.displayName
                    ? "settings-display-name-error"
                    : undefined
                }
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  if (profileFieldErrors.displayName) {
                    setProfileFieldErrors((prev) => ({
                      ...prev,
                      displayName: undefined,
                    }));
                  }
                }}
                className="mt-1.5"
              />
              {profileFieldErrors.displayName ? (
                <p
                  id="settings-display-name-error"
                  className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                >
                  {profileFieldErrors.displayName}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="settings-email"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Email
                </label>
                <Input
                  ref={emailRef}
                  id="settings-email"
                  type="email"
                  autoComplete="email"
                  spellCheck={false}
                  placeholder="you@domain.com"
                  value={email}
                  aria-invalid={profileFieldErrors.email ? "true" : "false"}
                  aria-describedby={
                    profileFieldErrors.email ? "settings-email-error" : undefined
                  }
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (profileFieldErrors.email) {
                      setProfileFieldErrors((prev) => ({
                        ...prev,
                        email: undefined,
                      }));
                    }
                  }}
                  className="mt-1.5"
                />
                {profileFieldErrors.email ? (
                  <p
                    id="settings-email-error"
                    className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                  >
                    {profileFieldErrors.email}
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="settings-telegram"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Telegram handle
                </label>
                <Input
                  ref={telegramRef}
                  id="settings-telegram"
                  type="text"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="@handle"
                  value={telegramHandle}
                  aria-invalid={
                    profileFieldErrors.telegramHandle ? "true" : "false"
                  }
                  aria-describedby={
                    profileFieldErrors.telegramHandle
                      ? "settings-telegram-error"
                      : undefined
                  }
                  onChange={(e) => {
                    setTelegramHandle(e.target.value);
                    if (profileFieldErrors.telegramHandle) {
                      setProfileFieldErrors((prev) => ({
                        ...prev,
                        telegramHandle: undefined,
                      }));
                    }
                  }}
                  className="mt-1.5"
                />
                {profileFieldErrors.telegramHandle ? (
                  <p
                    id="settings-telegram-error"
                    className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                  >
                    {profileFieldErrors.telegramHandle}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="settings-payout-chain"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Default payout network
                </label>
                <Select
                  id="settings-payout-chain"
                  value={payoutChainId}
                  onChange={(e) => {
                    const nextChainId = Number(
                      e.target.value
                    ) as SupportedChainId;
                    setPayoutChainId(nextChainId);
                    const nextTokens = getTokensForChain(nextChainId);
                    if (!nextTokens.some((t) => t.symbol === payoutToken)) {
                      setPayoutToken(nextTokens[0]?.symbol ?? "USDC");
                    }
                  }}
                  className="mt-1.5 min-h-12"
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
                  htmlFor="settings-payout-token"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Default settlement asset
                </label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                    <TokenIcon symbol={payoutToken} size={18} />
                  </span>
                  <Select
                    id="settings-payout-token"
                    value={payoutToken}
                    onChange={(e) =>
                      setPayoutToken(e.target.value as SupportedTokenSymbol)
                    }
                    className="min-h-12 pl-9"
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

            <div className="pt-1">
              <Button type="submit" variant="primary" disabled={profileSaving}>
                {profileSaving ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    Saving changes...
                  </>
                ) : (
                  "Save profile settings"
                )}
              </Button>
            </div>
          </form>
          </div>

          <aside className="space-y-4 xl:col-span-4">
            <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
              <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Appearance
              </h2>
              <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
                Choose Light, Dark, or follow your operating system preference.
              </p>
              <div className="mt-4">
                <ThemeToggle variant="segmented" className="w-full" />
              </div>
            </section>

            <section className="hira-vault rounded-[var(--hira-radius-card)] border p-6">
              <h2 className="font-display text-base font-semibold text-[var(--hira-vault-fg)]">
                Workspace defaults
              </h2>
              <dl className="mt-4 divide-y divide-[var(--hira-vault-border)] text-xs">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[var(--hira-vault-muted)]">Mode</dt>
                  <dd className="font-medium text-[var(--hira-vault-fg)]">
                    {defaultMode === "COMPANY" ? "Company" : "Talent"}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[var(--hira-vault-muted)]">Settlement rail</dt>
                  <dd className="tabular-money inline-flex items-center gap-1.5 font-medium text-[var(--hira-promo-accent)]">
                    <TokenIcon symbol={payoutToken} size={15} />
                    {payoutToken} · {getChainConfig(payoutChainId)?.shortName ?? payoutChainId}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[var(--hira-vault-muted)]">Hira fee</dt>
                  <dd className="tabular-money font-medium text-[var(--hira-vault-fg)]">
                    0% direct transfers · 0.3% swaps &amp; bridges
                  </dd>
                </div>
              </dl>
            </section>
          </aside>
        </div>
      </div>

      <SettingsWalletTab
        active={activeTab === "wallet"}
        isEmbeddedWallet={isEmbeddedWallet}
        activeWalletAddress={activeWalletAddress}
        explorerChainId={explorerChainId}
        toppingUp={toppingUp}
        exportingKey={exportingKey}
        walletActionError={walletActionError}
        clearWalletActionError={clearWalletActionError}
        openDeposit={openDeposit}
        openTopUp={openTopUp}
        exportPrivateKey={exportPrivateKey}
      />

      <SettingsTelegramTab
        active={activeTab === "telegram"}
        telegramConnected={user.telegramConnected}
        getAccessToken={getAccessToken}
        refreshUser={refreshUser}
      />

      <SettingsAgentKeysTab
        active={activeTab === "agent"}
        getAccessToken={getAccessToken}
      />
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center gap-2 text-sm text-[var(--hira-ink-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Loading settings...</span>
        </div>
      }
    >
      <SettingsInner />
    </Suspense>
  );
}

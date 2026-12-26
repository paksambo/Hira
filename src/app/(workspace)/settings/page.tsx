"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowDownToLine,
  Bot,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  MessageSquare,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { TokenIcon } from "@/components/ui/token-icon";
import { useWorkspace } from "@/components/workspace/workspace-context";
import {
  CHAIN_LIST,
  getChainConfig,
  getExplorerAddressUrl,
  isSupportedChainId,
  type SupportedChainId,
} from "@/config/chains";
import {
  formatTokenOptionLabel,
  getTokensForChain,
  type SupportedTokenSymbol,
} from "@/config/tokens";
import type { UserMode } from "@/db/schema";
import { AGENT_SCOPES, type AgentScope } from "@/lib/agent-scopes";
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

const SCOPE_LABELS: Record<AgentScope, string> = {
  "opportunities:read": "opportunities:read (search active roles)",
  "invoices:read": "invoices:read (read invoice status)",
  "invoices:write": "invoices:write (draft payment links)",
  "proposals:write": "proposals:write (submit contract proposals)",
};

interface AgentKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface TelegramLinkPayload {
  token: string;
  botUsername: string;
  deepLink: string;
  command: string;
  connected: boolean;
}

function formatDate(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Never";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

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
  const [walletCopied, setWalletCopied] = useState(false);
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

    const nextFieldErrors: {
      displayName?: string;
      email?: string;
      telegramHandle?: string;
    } = {};

    if (displayName.trim().length < 2) {
      nextFieldErrors.displayName = "Display name must be at least 2 characters.";
    }
    const trimmedEmail = email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextFieldErrors.email = "Enter a valid email address.";
    }
    const trimmedTg = telegramHandle.trim();
    if (trimmedTg && !/^@?[A-Za-z0-9_]{3,32}$/.test(trimmedTg)) {
      nextFieldErrors.telegramHandle =
        "Enter a valid Telegram handle (3 to 32 letters, numbers, or underscores).";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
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

  // Telegram Bot Link state
  const [tgGenerating, setTgGenerating] = useState(false);
  const [tgLink, setTgLink] = useState<TelegramLinkPayload | null>(null);
  const [tgError, setTgError] = useState<string | null>(null);
  const [tgCopied, setTgCopied] = useState(false);

  async function handleGenerateTelegramLink() {
    setTgError(null);
    setTgGenerating(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setTgError("Your session expired. Please sign in again.");
        return;
      }

      const res = await fetch("/api/settings/telegram", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = (await res.json()) as TelegramLinkPayload & { error?: string };
      if (!res.ok || !data.deepLink) {
        setTgError(data.error ?? "Unable to generate Telegram link.");
        return;
      }

      setTgLink(data);
    } catch {
      setTgError("Network error while generating Telegram link.");
    } finally {
      setTgGenerating(false);
    }
  }

  async function handleCopyCommand(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setTgCopied(true);
      setTimeout(() => setTgCopied(false), 1800);
    } catch {
      setTgError("Clipboard access was blocked by the browser.");
    }
  }

  // Connect Your Agent state
  const [keys, setKeys] = useState<AgentKeyRecord[]>([]);
  const [keysLoading, setKeysLoading] = useState(false);
  const [keysError, setKeysError] = useState<string | null>(null);
  const keysLoadedRef = useRef(false);
  const [keyFieldErrors, setKeyFieldErrors] = useState<{
    keyName?: string;
    scopes?: string;
  }>({});
  const [keyName, setKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<AgentScope[]>([
    ...AGENT_SCOPES,
  ]);
  const [creatingKey, setCreatingKey] = useState(false);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [skillCopied, setSkillCopied] = useState(false);

  const keysErrorRef = useRef<HTMLDivElement>(null);
  const keyNameInputRef = useRef<HTMLInputElement>(null);
  const generateKeyButtonRef = useRef<HTMLButtonElement>(null);

  // One-time secret modal state
  const [revealedKey, setRevealedKey] = useState<{
    name: string;
    plainKey: string;
  } | null>(null);
  const [secretCopied, setSecretCopied] = useState(false);
  const secretDialogRef = useRef<HTMLDialogElement>(null);
  const secretDialogPressedOutsideRef = useRef(false);
  const secretOpenerRef = useRef<HTMLElement | null>(null);

  const loadAgentKeys = useCallback(async () => {
    setKeysError(null);
    setKeysLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) return;

      const res = await fetch("/api/settings/agent-keys", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = (await res.json()) as {
        keys?: AgentKeyRecord[];
        error?: string;
      };
      if (!res.ok) {
        keysLoadedRef.current = false;
        setKeysError(data.error ?? "Unable to load agent API keys.");
        return;
      }
      keysLoadedRef.current = true;
      setKeys(data.keys ?? []);
    } catch {
      keysLoadedRef.current = false;
      setKeysError("Network error while loading agent API keys.");
    } finally {
      setKeysLoading(false);
    }
  }, [getAccessToken]);

  useEffect(() => {
    if (activeTab !== "agent" || keysLoadedRef.current) return;
    keysLoadedRef.current = true;
    void loadAgentKeys();
  }, [activeTab, loadAgentKeys]);

  useEffect(() => {
    const dialog = secretDialogRef.current;
    if (!dialog) return;
    if (revealedKey && !dialog.open) {
      dialog.showModal();
    } else if (!revealedKey && dialog.open) {
      dialog.close();
    }
  }, [revealedKey]);

  function toggleScope(scope: AgentScope) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  }

  async function handleCreateAgentKey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setKeysError(null);

    const nextKeyErrors: { keyName?: string; scopes?: string } = {};
    if (keyName.trim().length < 2) {
      nextKeyErrors.keyName =
        "Enter a descriptive key name (at least 2 characters).";
    }
    if (selectedScopes.length === 0) {
      nextKeyErrors.scopes = "Select at least one permission scope.";
    }
    if (Object.keys(nextKeyErrors).length > 0) {
      setKeyFieldErrors(nextKeyErrors);
      if (nextKeyErrors.keyName) {
        keyNameInputRef.current?.focus();
      } else {
        setKeysError(nextKeyErrors.scopes ?? null);
        requestAnimationFrame(() => keysErrorRef.current?.focus());
      }
      return;
    }

    setKeyFieldErrors({});
    secretOpenerRef.current =
      (document.activeElement as HTMLElement | null) ??
      generateKeyButtonRef.current;
    setCreatingKey(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setKeysError("Your session expired. Please sign in again.");
        requestAnimationFrame(() => keysErrorRef.current?.focus());
        return;
      }

      const res = await fetch("/api/settings/agent-keys", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: keyName.trim(),
          scopes: selectedScopes,
        }),
      });

      const data = (await res.json()) as {
        key?: AgentKeyRecord;
        plainKey?: string;
        error?: string;
      };

      if (!res.ok || !data.key || !data.plainKey) {
        setKeysError(data.error ?? "Unable to generate API key.");
        requestAnimationFrame(() => keysErrorRef.current?.focus());
        return;
      }

      setKeys((prev) => [data.key!, ...prev]);
      setKeyName("");
      setSecretCopied(false);
      setRevealedKey({
        name: data.key.name,
        plainKey: data.plainKey,
      });
    } catch {
      setKeysError("Network error while generating API key.");
      requestAnimationFrame(() => keysErrorRef.current?.focus());
    } finally {
      setCreatingKey(false);
    }
  }

  async function handleRevokeKey(id: string) {
    setKeysError(null);
    setRevokingId(id);
    try {
      const token = await getAccessToken();
      if (!token) return;

      const res = await fetch(`/api/settings/agent-keys/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = (await res.json()) as {
        key?: AgentKeyRecord;
        error?: string;
      };

      if (!res.ok || !data.key) {
        setKeysError(data.error ?? "Unable to revoke API key.");
        return;
      }

      setKeys((prev) =>
        prev.map((item) => (item.id === id ? data.key! : item))
      );
      setConfirmRevokeId((prev) => (prev === id ? null : prev));
    } catch {
      setKeysError("Network error while revoking API key.");
    } finally {
      setRevokingId(null);
    }
  }

  async function handleCopySkillMd() {
    setKeysError(null);
    try {
      const res = await fetch("/skill.md", { cache: "no-store" });
      if (!res.ok) throw new Error("Unable to fetch skill file.");
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setSkillCopied(true);
      setTimeout(() => setSkillCopied(false), 2000);
    } catch {
      setKeysError("Unable to copy SKILL.md to clipboard.");
    }
  }

  async function handleCopySecret() {
    if (!revealedKey) return;
    try {
      await navigator.clipboard.writeText(revealedKey.plainKey);
      setSecretCopied(true);
    } catch {
      setKeysError("Clipboard access was blocked. Copy the key manually.");
    }
  }

  function closeSecretModal() {
    setRevealedKey(null);
    setSecretCopied(false);
    requestAnimationFrame(() => {
      const target = secretOpenerRef.current ?? generateKeyButtonRef.current;
      target?.focus();
    });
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
  const explorerChain = getChainConfig(explorerChainId);

  async function handleCopyWalletAddress() {
    if (!activeWalletAddress) return;
    try {
      await navigator.clipboard.writeText(activeWalletAddress);
      setWalletCopied(true);
      setTimeout(() => setWalletCopied(false), 1800);
    } catch {
      // Clipboard may be blocked.
    }
  }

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
                    "flex cursor-pointer items-center gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-ink)]",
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
                    "flex cursor-pointer items-center gap-3 rounded-[var(--hira-radius-control)] border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-ink)]",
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
              <h3 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                Appearance
              </h3>
              <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
                Choose Light, Dark, or follow your operating system preference.
              </p>
              <div className="mt-4">
                <ThemeToggle variant="segmented" className="w-full" />
              </div>
            </section>

            <section className="hira-vault rounded-[var(--hira-radius-card)] border p-6">
              <h3 className="font-display text-base font-semibold text-[var(--hira-vault-fg)]">
                Workspace defaults
              </h3>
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

      <div
        role="tabpanel"
        id="panel-wallet"
        aria-labelledby="tab-wallet"
        hidden={activeTab !== "wallet"}
      >
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <section className="hira-card flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-6">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                  Hira Wallet
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--hira-status-paid-fg)]">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[var(--hira-accent)]"
                    aria-hidden="true"
                  />
                  {isEmbeddedWallet ? "Built-in wallet" : "External wallet"}
                </span>
              </div>

              <p className="mt-1.5 text-sm text-[var(--hira-ink-secondary)]">
                Receive invoice settlements, fund your balance, or send assets
                across Ethereum, Arbitrum, BSC, Base, and Polygon.
              </p>

              <div className="mt-5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--hira-ink)]">
                    Active address
                  </span>
                  {activeWalletAddress ? (
                    <a
                      href={getExplorerAddressUrl(
                        explorerChainId,
                        activeWalletAddress
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
                    >
                      View on {explorerChain?.shortName ?? "explorer"}
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>

                <div className="flex items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-2.5">
                  <code className="tabular-money min-w-0 flex-1 break-all px-1 text-xs text-[var(--hira-ink)]">
                    {activeWalletAddress || "Wallet pending"}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!activeWalletAddress}
                    onClick={() => void handleCopyWalletAddress()}
                  >
                    {walletCopied ? (
                      <>
                        <Check
                          className="h-3.5 w-3.5 text-[var(--hira-accent)]"
                          aria-hidden="true"
                        />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-2.5 border-t border-[var(--hira-border)] pt-4 sm:grid-cols-3">
              <Button
                type="button"
                variant="emerald"
                onClick={() => openDeposit(explorerChainId)}
              >
                <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
                Deposit
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={toppingUp}
                onClick={() => void openTopUp(explorerChainId)}
              >
                {toppingUp ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                )}
                Top up
              </Button>
              <Link
                href="/send"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-2.5 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Manage assets
              </Link>
            </div>
          </section>

          <section className="hira-card flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-6">
            <div>
              <div className="flex items-center gap-2">
                <KeyRound
                  className="h-5 w-5 text-[var(--hira-accent)]"
                  aria-hidden="true"
                />
                <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                  Private key backup
                </h2>
              </div>

              <p className="mt-1.5 text-sm text-[var(--hira-ink-secondary)]">
                Export your built-in Hira wallet private key for offline backup
                or import into another EVM wallet client.
              </p>

              <div className="mt-5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-pending-border)] bg-[var(--hira-status-pending-bg)] p-3.5 text-xs leading-relaxed text-[var(--hira-status-pending-fg)]">
                <div className="flex items-start gap-2">
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    Never share your private key or store it in plain text
                    chats. Privy loads the key inside an isolated secure modal
                    that Hira cannot read.
                  </span>
                </div>
              </div>

              {walletActionError ? (
                <div
                  role="alert"
                  className="mt-3 flex items-start justify-between gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3 py-2.5 text-xs text-[var(--hira-status-error-fg)]"
                >
                  <span>{walletActionError}</span>
                  <button
                    type="button"
                    onClick={clearWalletActionError}
                    className="shrink-0 font-semibold underline"
                  >
                    Dismiss
                  </button>
                </div>
              ) : null}
            </div>

            <div className="mt-6 border-t border-[var(--hira-border)] pt-4">
              {isEmbeddedWallet ? (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={exportingKey}
                  onClick={() => void exportPrivateKey()}
                >
                  {exportingKey ? (
                    <>
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                      Opening secure key export...
                    </>
                  ) : (
                    <>
                      <KeyRound className="h-4 w-4" aria-hidden="true" />
                      Export private key
                    </>
                  )}
                </Button>
              ) : (
                <p className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-3 text-xs text-[var(--hira-ink-secondary)]">
                  You signed in with an external wallet. Export or back up your
                  recovery phrase directly inside your connected wallet
                  provider.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>

      <div
        role="tabpanel"
        id="panel-telegram"
        aria-labelledby="tab-telegram"
        hidden={activeTab !== "telegram"}
      >
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
          <div className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 space-y-5 xl:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                Telegram bot notifications
              </h2>
              <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
                Receive a Telegram alert whenever an invoice or milestone settles on-chain.
              </p>
            </div>

            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[var(--hira-radius-pill)] border px-3 py-1 text-xs font-medium",
                user.telegramConnected
                  ? "border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] text-[var(--hira-status-paid-fg)]"
                  : "border-[var(--hira-border)] bg-[var(--hira-subtle)] text-[var(--hira-ink-secondary)]"
              )}
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  user.telegramConnected
                    ? "bg-[var(--hira-accent)]"
                    : "bg-[var(--hira-indicator-idle)]"
                )}
                aria-hidden="true"
              />
              {user.telegramConnected ? "Connected" : "Not connected"}
            </span>
          </div>

          {tgError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3.5 py-3 text-sm text-[var(--hira-status-error-fg)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{tgError}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="primary"
              disabled={tgGenerating}
              onClick={handleGenerateTelegramLink}
            >
              {tgGenerating ? (
                <>
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                  Generating link...
                </>
              ) : user.telegramConnected ? (
                "Generate new link"
              ) : (
                "Generate Telegram link"
              )}
            </Button>
          </div>

          {tgLink ? (
            <div className="space-y-4 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
              <div>
                <p className="text-xs font-medium text-[var(--hira-ink-secondary)]">
                  Step 1: Open the Hira bot in Telegram and press Start
                </p>
                <a
                  href={tgLink.deepLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-accent-fg)] transition-colors hover:bg-[var(--hira-accent-hover)]"
                >
                  Open @{tgLink.botUsername}
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>

              <div>
                <p className="text-xs font-medium text-[var(--hira-ink-secondary)]">
                  Or paste this verification command directly in the bot chat
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="tabular-money flex-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-2.5 text-xs text-[var(--hira-ink)]">
                    {tgLink.command}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleCopyCommand(tgLink.command)}
                  >
                    {tgCopied ? (
                      <>
                        <Check
                          className="h-4 w-4 text-[var(--hira-accent)]"
                          aria-hidden="true"
                        />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        Copy command
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
          </div>

          <aside className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-5">
            <h3 className="font-display text-base font-semibold text-[var(--hira-ink)]">
              Bot menu, Mini App &amp; alerts
            </h3>
            <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
              Press /start or /menu in the Hira bot anytime to open interactive
              quick buttons and launch the Hira Mini App inside Telegram.
            </p>
            <ul className="mt-4 space-y-2.5 text-xs text-[var(--hira-ink-secondary)]">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-accent)]" aria-hidden="true" />
                <span>One-tap Telegram Mini App launcher for invoices, opportunities, and asset management.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-accent)]" aria-hidden="true" />
                <span>Incoming invoice payments and cross-network settlement completion alerts.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-accent)]" aria-hidden="true" />
                <span>Automatic alerts for completed full payments and sequential milestone settlements.</span>
              </li>
            </ul>
          </aside>
        </div>
      </div>

      <div
        role="tabpanel"
        id="panel-agent"
        aria-labelledby="tab-agent"
        hidden={activeTab !== "agent"}
      >
        <div className="space-y-6">
          {/* Skill Documentation Panel */}
          <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                    Connect AI agent
                  </h2>
                  <span className="inline-flex items-center gap-1.5 rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-3 py-1 text-xs font-medium text-[var(--hira-status-paid-fg)]">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Read &amp; draft only · zero autonomous transfers
                  </span>
                </div>
                <p className="max-w-2xl text-sm text-[var(--hira-ink-secondary)]">
                  Give your personal AI assistant scoped access to search
                  opportunities, monitor invoices, and draft payment links or
                  proposals. Funds never move without human review and signing.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href="/skill.md"
                  download="SKILL.md"
                  className="inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 py-2 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download SKILL.md
                </a>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleCopySkillMd()}
                >
                  {skillCopied ? (
                    <>
                      <Check
                        className="h-4 w-4 text-[var(--hira-accent)]"
                        aria-hidden="true"
                      />
                      Copied SKILL.md
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      Copy SKILL.md
                    </>
                  )}
                </Button>
              </div>
            </div>
          </section>

          {/* Generate New API Key Panel */}
          <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
            <h3 className="font-display text-base font-semibold text-[var(--hira-ink)]">
              Create scoped agent key
            </h3>
            <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
              Keys are hashed with SHA-256 on our servers and revealed only once
              at creation.
            </p>

            {keysError ? (
              <div
                ref={keysErrorRef}
                tabIndex={-1}
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3.5 py-3 text-sm text-[var(--hira-status-error-fg)]"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{keysError}</span>
              </div>
            ) : null}

            <form
              onSubmit={handleCreateAgentKey}
              noValidate
              className="mt-5 space-y-4"
            >
              <div>
                <label
                  htmlFor="agent-key-name"
                  className="block text-sm font-medium text-[var(--hira-ink)]"
                >
                  Key label
                </label>
                <Input
                  ref={keyNameInputRef}
                  id="agent-key-name"
                  type="text"
                  placeholder="e.g. Personal Research Assistant"
                  maxLength={60}
                  value={keyName}
                  aria-invalid={keyFieldErrors.keyName ? "true" : "false"}
                  aria-describedby={
                    keyFieldErrors.keyName ? "agent-key-name-error" : undefined
                  }
                  onChange={(e) => {
                    setKeyName(e.target.value);
                    if (keyFieldErrors.keyName) {
                      setKeyFieldErrors((prev) => ({
                        ...prev,
                        keyName: undefined,
                      }));
                    }
                  }}
                  className="mt-1.5 max-w-md"
                />
                {keyFieldErrors.keyName ? (
                  <p
                    id="agent-key-name-error"
                    className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                  >
                    {keyFieldErrors.keyName}
                  </p>
                ) : null}
              </div>

              <fieldset>
                <legend className="text-sm font-medium text-[var(--hira-ink)]">
                  Allowed scopes
                </legend>
                <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {AGENT_SCOPES.map((scope) => {
                    const checked = selectedScopes.includes(scope);
                    return (
                      <label
                        key={scope}
                        htmlFor={`scope-${scope}`}
                        className={cn(
                          "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[var(--hira-radius-control)] border px-3.5 py-2 text-xs font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-ink)]",
                          checked
                            ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)] text-[var(--hira-ink)]"
                            : "border-[var(--hira-border)] bg-[var(--hira-surface)] text-[var(--hira-ink-secondary)] hover:border-[var(--hira-border-hover)]"
                        )}
                      >
                        <input
                          id={`scope-${scope}`}
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleScope(scope)}
                          className="h-4 w-4"
                        />
                        <span className="font-mono">{SCOPE_LABELS[scope]}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <Button
                ref={generateKeyButtonRef}
                type="submit"
                variant="primary"
                disabled={creatingKey}
              >
                {creatingKey ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    Generating key...
                  </>
                ) : (
                  <>
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    Generate API key
                  </>
                )}
              </Button>
            </form>
          </section>

          {/* Existing Agent API Keys */}
          <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
            <h3 className="font-display text-base font-semibold text-[var(--hira-ink)]">
              Active &amp; revoked keys
            </h3>

            {keysLoading ? (
              <div className="mt-4 flex items-center gap-2 text-sm text-[var(--hira-ink-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Loading API keys...</span>
              </div>
            ) : keys.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--hira-ink-secondary)]">
                No agent keys created yet. Generate one above to connect your
                assistant.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-[var(--hira-border)]">
                {keys.map((item) => {
                  const isRevoked = item.revokedAt !== null;
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--hira-ink)]">
                            {item.name}
                          </span>
                          <code className="tabular-money rounded bg-[var(--hira-subtle)] px-2 py-0.5 text-xs text-[var(--hira-ink-secondary)]">
                            {item.keyPrefix}...
                          </code>
                          <span
                            className={cn(
                              "inline-flex items-center rounded-[var(--hira-radius-pill)] px-2.5 py-0.5 text-xs font-medium",
                              isRevoked
                                ? "bg-[var(--hira-status-locked-bg)] text-[var(--hira-status-locked-fg)]"
                                : "bg-[var(--hira-status-paid-bg)] text-[var(--hira-status-paid-fg)]"
                            )}
                          >
                            {isRevoked ? "Revoked" : "Active"}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--hira-ink-muted)]">
                          <span>Created {formatDate(item.createdAt)}</span>
                          <span>·</span>
                          <span>Last used {formatDate(item.lastUsedAt)}</span>
                          <span>·</span>
                          <span className="font-mono">
                            {item.scopes.join(", ")}
                          </span>
                        </div>
                      </div>

                      {!isRevoked ? (
                        confirmRevokeId === item.id ? (
                          <div
                            role="alert"
                            className="flex flex-wrap items-center justify-end gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3 py-2 text-xs text-[var(--hira-status-error-fg)]"
                          >
                            <span>
                              Revoke &ldquo;{item.name}&rdquo;? Any AI assistant
                              using this key will lose access right away.
                            </span>
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={revokingId === item.id}
                                onClick={() => setConfirmRevokeId(null)}
                              >
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                disabled={revokingId === item.id}
                                onClick={() => void handleRevokeKey(item.id)}
                              >
                                {revokingId === item.id ? (
                                  <Loader2
                                    className="h-3.5 w-3.5 animate-spin"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                Revoke key
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={revokingId === item.id}
                            onClick={() => setConfirmRevokeId(item.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Revoke
                          </Button>
                        )
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* One-time secret reveal native <dialog> */}
      <dialog
        ref={secretDialogRef}
        aria-labelledby="agent-secret-modal-title"
        {...({ closedby: "any" } as Record<string, string>)}
        onPointerDown={(e) => {
          const dialog = secretDialogRef.current;
          if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
          const r = dialog.getBoundingClientRect();
          secretDialogPressedOutsideRef.current =
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom;
        }}
        onPointerUp={(e) => {
          const dialog = secretDialogRef.current;
          if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
          const r = dialog.getBoundingClientRect();
          const outside =
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom;
          if (secretDialogPressedOutsideRef.current && outside) {
            closeSecretModal();
          }
          secretDialogPressedOutsideRef.current = false;
        }}
        onClose={closeSecretModal}
        className="m-auto w-[min(520px,calc(100dvw-2rem))] rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 text-[var(--hira-ink)] shadow-xl backdrop:bg-[var(--hira-backdrop)]"
      >
        {revealedKey ? (
          <div className="space-y-4">
            <h2
              id="agent-secret-modal-title"
              className="font-display text-lg font-bold text-[var(--hira-ink)]"
            >
              Save your API key now
            </h2>
            <p className="text-sm text-[var(--hira-ink-secondary)]">
              This is the only time{" "}
              <span className="font-semibold text-[var(--hira-ink)]">
                {revealedKey.name}
              </span>{" "}
              will be displayed in full. Store it securely in your agent
              configuration.
            </p>

            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3.5">
              <code className="tabular-money block break-all text-xs text-[var(--hira-ink)]">
                {revealedKey.plainKey}
              </code>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={closeSecretModal}
              >
                {secretCopied ? "Done" : "Close without copying"}
              </Button>
              <Button
                type="button"
                variant="primary"
                autoFocus
                onClick={() => void handleCopySecret()}
              >
                {secretCopied ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    Copied key
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Copy API key
                  </>
                )}
              </Button>
            </div>
          </div>
        ) : null}
      </dialog>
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

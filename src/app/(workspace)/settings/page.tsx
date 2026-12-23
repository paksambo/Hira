"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Bot,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  MessageSquare,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { CHAIN_LIST, type SupportedChainId } from "@/config/chains";
import {
  getTokensForChain,
  type SupportedTokenSymbol,
} from "@/config/tokens";
import type { UserMode } from "@/db/schema";
import { AGENT_SCOPES, type AgentScope } from "@/lib/agent-scopes";
import { cn } from "@/lib/utils";

type SettingsTab = "profile" | "telegram" | "agent";

const TAB_ITEMS: ReadonlyArray<{
  id: SettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "profile", label: "Profile & Default Payout", icon: UserIcon },
  { id: "telegram", label: "Telegram Bot Link", icon: MessageSquare },
  { id: "agent", label: "Connect Your Agent", icon: Bot },
];

const SCOPE_LABELS: Record<AgentScope, string> = {
  "opportunities:read": "opportunities:read (search active roles)",
  "invoices:read": "invoices:read (read invoice status)",
  "invoices:write": "invoices:write (draft /pay links)",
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
  if (raw === "telegram") return "telegram";
  if (raw === "agent") return "agent";
  return "profile";
}

function SettingsInner() {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const { user, setActiveMode, refreshUser, getAccessToken } = useWorkspace();

  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    parseTabParam(tabParam)
  );
  const tabRefs = useRef<Record<SettingsTab, HTMLButtonElement | null>>({
    profile: null,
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

  return (
    <div className="space-y-6">
      <header className="space-y-1.5">
        <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)] sm:text-3xl">
          Workspace Settings
        </h1>
        <p className="max-w-2xl text-sm text-[var(--hira-ink-secondary)]">
          Manage your profile defaults, Telegram notifications, and read-only
          assistant credentials.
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

      {/* Tab Panel 1: Profile & Default Payout */}
      <div
        role="tabpanel"
        id="panel-profile"
        aria-labelledby="tab-profile"
        hidden={activeTab !== "profile"}
      >
        <div className="max-w-2xl rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            Profile & Default Payout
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
                <Select
                  id="settings-payout-token"
                  value={payoutToken}
                  onChange={(e) =>
                    setPayoutToken(e.target.value as SupportedTokenSymbol)
                  }
                  className="mt-1.5 min-h-12"
                >
                  {availableTokens.map((token) => (
                    <option key={token.symbol} value={token.symbol}>
                      {token.symbol}
                    </option>
                  ))}
                </Select>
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
                  "Save Profile Settings"
                )}
              </Button>
            </div>
          </form>

          <div className="mt-8 border-t border-[var(--hira-border)] pt-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                  Appearance
                </h3>
                <p className="mt-0.5 text-xs text-[var(--hira-ink-secondary)]">
                  Choose Light, Dark, or follow your system preference.
                </p>
              </div>
              <ThemeToggle variant="segmented" />
            </div>
          </div>
        </div>
      </div>

      {/* Tab Panel 2: Telegram Bot Link */}
      <div
        role="tabpanel"
        id="panel-telegram"
        aria-labelledby="tab-telegram"
        hidden={activeTab !== "telegram"}
      >
        <div className="max-w-2xl rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                Telegram Bot Notifications
              </h2>
              <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
                Receive instant alerts when invoices settle, milestones unlock,
                or contract hires occur.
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
                "Generate New Link"
              ) : (
                "Generate Telegram Link"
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
                        Copy Command
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Tab Panel 3: Connect Your Agent */}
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
                    Connect Your Agent
                  </h2>
                  <span className="inline-flex items-center gap-1.5 rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-3 py-1 text-xs font-medium text-[var(--hira-status-paid-fg)]">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Read &amp; Draft Only · Zero Autonomous Transfers
                  </span>
                </div>
                <p className="max-w-2xl text-sm text-[var(--hira-ink-secondary)]">
                  Give your personal AI assistant scoped access to search
                  opportunities, monitor invoices, and draft /pay links or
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
              Create Scoped Agent Key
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
                    Generate API Key
                  </>
                )}
              </Button>
            </form>
          </section>

          {/* Existing Agent API Keys */}
          <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
            <h3 className="font-display text-base font-semibold text-[var(--hira-ink)]">
              Active &amp; Revoked Keys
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
                        <Button
                          type="button"
                          variant="outline"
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
                          Revoke
                        </Button>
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
        closedby="any"
        onClick={(e) => {
          if (e.target === e.currentTarget) closeSecretModal();
        }}
        onClose={closeSecretModal}
        className="m-auto w-[min(520px,calc(100dvw-2rem))] rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 text-[var(--hira-ink)] shadow-xl overscroll-contain backdrop:bg-[var(--hira-backdrop)] backdrop:overflow-hidden backdrop:overscroll-contain"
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
                Done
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
                    Copied Key
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Copy API Key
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

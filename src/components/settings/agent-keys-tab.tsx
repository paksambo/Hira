"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { AGENT_SCOPES, type AgentScope } from "@/lib/agent-scopes";
import { cn } from "@/lib/utils";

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

export interface SettingsAgentKeysTabProps {
  readonly active: boolean;
  readonly getAccessToken: () => Promise<string | null>;
}

export function SettingsAgentKeysTab({
  active,
  getAccessToken,
}: SettingsAgentKeysTabProps) {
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

  const keysErrorRef = useRef<HTMLDivElement>(null);
  const keyNameInputRef = useRef<HTMLInputElement>(null);
  const generateKeyButtonRef = useRef<HTMLButtonElement>(null);

  const [revealedKey, setRevealedKey] = useState<{
    name: string;
    plainKey: string;
  } | null>(null);
  const [secretCopied, setSecretCopied] = useState(false);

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
    if (!active || keysLoadedRef.current) return;
    keysLoadedRef.current = true;
    void loadAgentKeys();
  }, [active, loadAgentKeys]);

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

      const res = await fetch(
        `/api/settings/agent-keys/${encodeURIComponent(id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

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

  async function getSkillMdText(): Promise<string> {
    setKeysError(null);
    const res = await fetch("/skill.md", { cache: "no-store" });
    if (!res.ok) {
      throw new Error("Unable to fetch skill file.");
    }
    return res.text();
  }

  function closeSecretModal() {
    setRevealedKey(null);
    setSecretCopied(false);
  }

  return (
    <>
      <div
        role="tabpanel"
        id="panel-agent"
        aria-labelledby="tab-agent"
        hidden={!active}
      >
        <div className="space-y-6">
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
                <CopyButton
                  variant="outline"
                  size="default"
                  getValue={getSkillMdText}
                  label="Copy SKILL.md"
                  copiedLabel="Copied SKILL.md"
                  copiedAnnouncement="SKILL.md copied to clipboard."
                  resetMs={2000}
                  onCopyError={() =>
                    setKeysError("Unable to copy SKILL.md to clipboard.")
                  }
                />
              </div>
            </div>
          </section>

          <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
            <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
              Create scoped agent key
            </h2>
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
                          "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[var(--hira-radius-control)] border px-3.5 py-2 text-xs font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]",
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

          <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
            <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
              Active &amp; revoked keys
            </h2>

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
                      <div className="min-w-0 space-y-1.5">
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
                                  <Trash2
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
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

      <Dialog
        open={revealedKey !== null}
        onClose={closeSecretModal}
        ariaLabelledBy="agent-secret-modal-title"
        returnFocusTo={generateKeyButtonRef}
        className="w-[min(520px,calc(100dvw-2rem))] p-6"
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
              <CopyButton
                variant="primary"
                size="default"
                autoFocus
                value={revealedKey.plainKey}
                label="Copy API key"
                copiedLabel="Copied key"
                copiedAnnouncement="Agent API key copied to clipboard."
                resetMs={0}
                copiedIconClassName="text-current"
                onCopiedChange={(ok) => {
                  if (ok) setSecretCopied(true);
                }}
                onCopyError={() =>
                  setKeysError(
                    "Clipboard access was blocked. Copy the key manually."
                  )
                }
              />
            </div>
          </div>
        ) : null}
      </Dialog>
    </>
  );
}

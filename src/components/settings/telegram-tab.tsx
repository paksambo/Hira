"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { cn } from "@/lib/utils";

interface TelegramLinkPayload {
  botUsername: string;
  deepLink: string;
  command: string;
  expiresInSeconds: number;
}

export interface SettingsTelegramTabProps {
  readonly active: boolean;
  readonly telegramConnected: boolean;
  readonly getAccessToken: () => Promise<string | null>;
  readonly refreshUser: () => Promise<void>;
}

export function SettingsTelegramTab({
  active,
  telegramConnected,
  getAccessToken,
  refreshUser,
}: SettingsTelegramTabProps) {
  const [tgGenerating, setTgGenerating] = useState(false);
  const [tgChecking, setTgChecking] = useState(false);
  const [tgDisconnecting, setTgDisconnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [tgStatusMessage, setTgStatusMessage] = useState<string | null>(null);
  const [tgLink, setTgLink] = useState<TelegramLinkPayload | null>(null);
  const [tgError, setTgError] = useState<string | null>(null);

  const handleCheckTelegramConnection = useCallback(async () => {
    setTgChecking(true);
    setTgError(null);
    try {
      await refreshUser();
    } catch {
      setTgError("Unable to check Telegram connection right now.");
    } finally {
      setTgChecking(false);
    }
  }, [refreshUser]);

  useEffect(() => {
    if (!active || !tgLink || telegramConnected) return;
    const timer = window.setInterval(() => {
      void refreshUser();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [active, tgLink, telegramConnected, refreshUser]);

  async function handleGenerateTelegramLink() {
    setTgError(null);
    setTgStatusMessage(null);
    setConfirmDisconnect(false);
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

      const data = (await res.json()) as TelegramLinkPayload & {
        error?: string;
      };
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

  async function handleDisconnectTelegram() {
    setTgError(null);
    setTgStatusMessage(null);
    setTgDisconnecting(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setTgError("Your session expired. Please sign in again.");
        return;
      }

      const res = await fetch("/api/settings/telegram", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setTgError(data.error ?? "Unable to disconnect Telegram right now.");
        return;
      }

      setTgLink(null);
      setConfirmDisconnect(false);
      await refreshUser();
      setTgStatusMessage("Telegram alerts disconnected.");
    } catch {
      setTgError("Network error while disconnecting Telegram.");
    } finally {
      setTgDisconnecting(false);
    }
  }

  return (
    <div
      role="tabpanel"
      id="panel-telegram"
      aria-labelledby="tab-telegram"
      hidden={!active}
    >
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        <div className="hira-card space-y-5 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                Telegram bot notifications
              </h2>
              <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
                Receive a Telegram alert whenever an invoice or milestone
                settles on-chain.
              </p>
            </div>

            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[var(--hira-radius-pill)] border px-3 py-1 text-xs font-medium",
                telegramConnected
                  ? "border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] text-[var(--hira-status-paid-fg)]"
                  : "border-[var(--hira-border)] bg-[var(--hira-subtle)] text-[var(--hira-ink-secondary)]"
              )}
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  telegramConnected
                    ? "bg-[var(--hira-accent)]"
                    : "bg-[var(--hira-indicator-idle)]"
                )}
                aria-hidden="true"
              />
              {telegramConnected ? "Connected" : "Not connected"}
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

          {tgStatusMessage ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-3.5 py-3 text-sm text-[var(--hira-status-paid-fg)]"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{tgStatusMessage}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="primary"
              disabled={tgGenerating || tgDisconnecting}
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
              ) : telegramConnected ? (
                "Generate new link"
              ) : (
                "Generate Telegram link"
              )}
            </Button>

            {telegramConnected && !confirmDisconnect ? (
              <Button
                type="button"
                variant="outline"
                disabled={tgGenerating || tgDisconnecting}
                onClick={() => {
                  setTgError(null);
                  setTgStatusMessage(null);
                  setConfirmDisconnect(true);
                }}
              >
                Disconnect Telegram
              </Button>
            ) : null}

            {tgLink && !telegramConnected ? (
              <Button
                type="button"
                variant="outline"
                disabled={tgChecking}
                onClick={() => void handleCheckTelegramConnection()}
              >
                {tgChecking ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    Checking...
                  </>
                ) : (
                  "Check connection"
                )}
              </Button>
            ) : null}
          </div>

          {telegramConnected && confirmDisconnect ? (
            <div
              role="region"
              aria-label="Confirm Telegram disconnect"
              className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3.5 text-xs text-[var(--hira-status-error-fg)]"
            >
              <span>
                Stop sending settlement alerts to your linked Telegram chat?
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={tgDisconnecting}
                  onClick={() => setConfirmDisconnect(false)}
                >
                  Keep connected
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={tgDisconnecting}
                  onClick={() => void handleDisconnectTelegram()}
                >
                  {tgDisconnecting ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                      Disconnecting...
                    </>
                  ) : (
                    "Confirm disconnect"
                  )}
                </Button>
              </div>
            </div>
          ) : null}

          {tgLink && !telegramConnected ? (
            <p role="status" className="text-xs text-[var(--hira-ink-muted)]">
              Waiting for Telegram confirmation. Checking automatically every 5
              seconds.
            </p>
          ) : null}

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
                  <code className="tabular-money min-w-0 flex-1 break-all rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-2.5 text-xs text-[var(--hira-ink)]">
                    {tgLink.command}
                  </code>
                  <CopyButton
                    variant="outline"
                    size="default"
                    value={tgLink.command}
                    label="Copy command"
                    copiedLabel="Copied"
                    copiedAnnouncement="Telegram verification command copied to clipboard."
                    onCopyError={(msg) => setTgError(msg)}
                  />
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <aside className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-5">
          <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
            Bot menu, Mini App &amp; alerts
          </h2>
          <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
            Press /start or /menu in the Hira bot anytime to open interactive
            quick buttons and launch the Hira Mini App inside Telegram.
          </p>
          <ul className="mt-4 space-y-2.5 text-xs text-[var(--hira-ink-secondary)]">
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-accent)]"
                aria-hidden="true"
              />
              <span>
                One-tap Telegram Mini App launcher for invoices, opportunities,
                and Wallet &amp; Send.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-accent)]"
                aria-hidden="true"
              />
              <span>
                Incoming invoice payments and cross-network settlement
                completion alerts.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-accent)]"
                aria-hidden="true"
              />
              <span>
                Automatic alerts for completed full payments and sequential
                milestone settlements.
              </span>
            </li>
          </ul>
        </aside>
      </div>
    </div>
  );
}

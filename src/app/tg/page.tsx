"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Script from "next/script";
import { useTheme } from "next-themes";
import {
  ArrowLeftRight,
  ArrowRight,
  Briefcase,
  FilePlus2,
  LayoutGrid,
  MessageSquare,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { HiraLogo } from "@/components/ui/hira-logo";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";

interface TelegramWebAppInstance {
  ready?: () => void;
  expand?: () => void;
  colorScheme?: "light" | "dark";
  onEvent?: (eventType: string, callback: () => void) => void;
  offEvent?: (eventType: string, callback: () => void) => void;
  initDataUnsafe?: {
    user?: {
      first_name?: string;
      username?: string;
    };
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppInstance;
    };
  }
}

const ALLOWED_MINI_APP_PREFIXES = [
  "/dashboard",
  "/invoices",
  "/opportunities",
  "/send",
  "/transactions",
  "/settings",
  "/pay/",
] as const;

function sanitizeTargetPath(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  const allowed = ALLOWED_MINI_APP_PREFIXES.some(
    (prefix) => trimmed === prefix || trimmed.startsWith(prefix)
  );
  return allowed ? trimmed : null;
}

function TelegramMiniAppInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = sanitizeTargetPath(searchParams.get("to"));
  const { setTheme } = useTheme();

  const [tgFirstName, setTgFirstName] = useState<string | null>(null);
  const [inTelegram, setInTelegram] = useState(false);

  const syncTelegramTheme = useCallback(
    (webApp: TelegramWebAppInstance) => {
      try {
        const storedTheme = window.localStorage.getItem("theme");
        if (storedTheme && storedTheme !== "system") return;
      } catch {
        // Ignore storage read restrictions inside embedded webviews.
      }
      if (webApp.colorScheme === "dark" || webApp.colorScheme === "light") {
        setTheme(webApp.colorScheme);
      }
    },
    [setTheme]
  );

  const initTelegramSdk = useCallback(() => {
    const webApp = window.Telegram?.WebApp;
    if (!webApp) return;
    webApp.ready?.();
    webApp.expand?.();
    setInTelegram(true);
    syncTelegramTheme(webApp);
    const firstName = webApp.initDataUnsafe?.user?.first_name;
    if (firstName) {
      setTgFirstName(firstName);
    }
  }, [syncTelegramTheme]);

  useEffect(() => {
    initTelegramSdk();
    const webApp = window.Telegram?.WebApp;
    if (!webApp?.onEvent) return;
    const handleThemeChanged = () => syncTelegramTheme(webApp);
    webApp.onEvent("themeChanged", handleThemeChanged);
    return () => {
      webApp.offEvent?.("themeChanged", handleThemeChanged);
    };
  }, [initTelegramSdk, syncTelegramTheme]);

  useEffect(() => {
    if (redirectTarget) {
      router.replace(redirectTarget);
    }
  }, [redirectTarget, router]);

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <Script
        src="https://telegram.org/js/telegram-web-app.js"
        strategy="afterInteractive"
        onLoad={initTelegramSdk}
      />

      <header className="sticky top-0 z-20 border-b border-[var(--hira-border)] bg-[var(--hira-surface)]">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <HiraLogo size={24} priority />
            <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--hira-status-paid-fg)]">
              Mini App
            </span>
          </div>
          <ThemeToggle variant="compact" />
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-5 px-4 py-5"
      >
        <section className="hira-vault rounded-[var(--hira-radius-card)] border p-5">
          <p className="text-xs font-medium text-[var(--hira-promo-accent)]">
            {inTelegram ? "Telegram Mini App connected" : "Hira mobile hub"}
          </p>
          <h1 className="mt-1 font-display text-xl font-bold text-[var(--hira-vault-fg)]">
            {tgFirstName ? `Welcome back, ${tgFirstName}` : "Hira workspace"}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--hira-vault-muted)]">
            Create payment links, browse remote roles and bounties, and settle
            stablecoin payouts (0% direct transfers · 0.3% swaps &amp; bridges).
          </p>

          <Link
            href="/dashboard"
            className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-promo-cta-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--hira-promo-cta-fg)] transition-colors hover:bg-[var(--hira-promo-cta-hover)]"
          >
            <LayoutGrid className="h-4 w-4" aria-hidden="true" />
            Open workspace
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </section>

        <section aria-label="Quick actions" className="grid grid-cols-2 gap-3">
          <Link
            href="/invoices/new"
            className="hira-card flex flex-col justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4 transition-colors hover:border-[var(--hira-border-hover)]"
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-soft)] text-[var(--hira-accent-text)]">
              <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display text-sm font-semibold text-[var(--hira-ink)]">
                New invoice
              </p>
              <p className="mt-0.5 text-xs text-[var(--hira-ink-secondary)]">
                Create payment link
              </p>
            </div>
          </Link>

          <Link
            href="/opportunities"
            className="hira-card flex flex-col justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4 transition-colors hover:border-[var(--hira-border-hover)]"
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)] text-[var(--hira-ink)]">
              <Briefcase className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display text-sm font-semibold text-[var(--hira-ink)]">
                Opportunities
              </p>
              <p className="mt-0.5 text-xs text-[var(--hira-ink-secondary)]">
                Bounties &amp; roles
              </p>
            </div>
          </Link>

          <Link
            href="/send"
            className="hira-card flex flex-col justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4 transition-colors hover:border-[var(--hira-border-hover)]"
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)] text-[var(--hira-ink)]">
              <Wallet className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display text-sm font-semibold text-[var(--hira-ink)]">
                Wallet &amp; Send
              </p>
              <p className="mt-0.5 text-xs text-[var(--hira-ink-secondary)]">
                Balances &amp; send
              </p>
            </div>
          </Link>

          <Link
            href="/transactions"
            className="hira-card flex flex-col justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4 transition-colors hover:border-[var(--hira-border-hover)]"
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)] text-[var(--hira-ink)]">
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display text-sm font-semibold text-[var(--hira-ink)]">
                Transactions
              </p>
              <p className="mt-0.5 text-xs text-[var(--hira-ink-secondary)]">
                PDF receipts
              </p>
            </div>
          </Link>
        </section>

        <Link
          href="/settings?tab=telegram"
          className="flex min-h-12 items-center justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 py-3.5 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
        >
          <span className="flex items-center gap-2.5">
            <MessageSquare
              className="h-4 w-4 text-[var(--hira-accent)]"
              aria-hidden="true"
            />
            Connect Telegram settlement alerts
          </span>
          <ArrowRight className="h-4 w-4 text-[var(--hira-ink-muted)]" aria-hidden="true" />
        </Link>
      </main>

      <footer className="mx-auto w-full max-w-lg px-4 pb-5 pt-2">
        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-[var(--hira-ink-muted)]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--hira-accent)]" aria-hidden="true" />
          Non-custodial settlement across Ethereum, Base, Arbitrum, Polygon, and BNB
        </p>
      </footer>
    </div>
  );
}

export default function TelegramMiniAppPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-[var(--hira-canvas)] text-sm text-[var(--hira-ink-secondary)]">
          Loading Hira Mini App...
        </div>
      }
    >
      <TelegramMiniAppInner />
    </Suspense>
  );
}

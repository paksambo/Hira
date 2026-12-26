"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Menu, Plus, Wallet, X } from "lucide-react";
import { usePrivySession } from "@/app/providers";
import { HiraLogo } from "@/components/ui/hira-logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import type { UserMode } from "@/db/schema";
import { cn } from "@/lib/utils";

interface CachedSessionMode {
  mode: UserMode;
  displayName?: string | null;
}

const MODE_CACHE_KEY = "hira-header-session-mode";

function readCachedMode(): CachedSessionMode | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(MODE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedSessionMode>;
    if (parsed.mode === "TALENT" || parsed.mode === "COMPANY") {
      return { mode: parsed.mode, displayName: parsed.displayName ?? null };
    }
    return null;
  } catch {
    return null;
  }
}

export interface OpportunitiesHeaderProps {
  activeRoute: "list" | "new" | "detail";
  returnTo: string;
}

export function OpportunitiesHeader({
  activeRoute,
  returnTo,
}: OpportunitiesHeaderProps) {
  const { ready, authenticated, getAccessToken } = usePrivySession();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sessionMode, setSessionMode] = useState<CachedSessionMode | null>(
    () => readCachedMode()
  );
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);

  const isAuthed = ready && authenticated;

  useEffect(() => {
    if (!isAuthed) return;
    let cancelled = false;
    async function loadSessionSummary() {
      try {
        const token = await getAccessToken();
        if (!token || cancelled) return;
        const res = await fetch("/api/me", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          user?: { activeMode?: UserMode; displayName?: string | null };
        };
        const mode = data.user?.activeMode;
        if (mode === "TALENT" || mode === "COMPANY") {
          const next: CachedSessionMode = {
            mode,
            displayName: data.user?.displayName ?? null,
          };
          setSessionMode(next);
          try {
            window.sessionStorage.setItem(MODE_CACHE_KEY, JSON.stringify(next));
          } catch {
            // Ignore storage errors.
          }
        }
      } catch {
        // Non-blocking enhancement; header still renders core links.
      }
    }
    void loadSessionSummary();
    return () => {
      cancelled = true;
    };
  }, [isAuthed, getAccessToken]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
        mobileMenuTriggerRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  const workspaceNavLinks = isAuthed
    ? [
        { href: "/dashboard", label: "Dashboard", active: false },
        {
          href: "/opportunities",
          label: "Opportunities",
          active: activeRoute === "list" || activeRoute === "detail",
        },
        { href: "/invoices", label: "Invoices", active: false },
        { href: "/send", label: "Wallet & Send", active: false },
        { href: "/transactions", label: "Transactions", active: false },
      ]
    : [
        {
          href: "/opportunities",
          label: "Opportunities",
          active: activeRoute === "list" || activeRoute === "detail",
        },
        { href: "/help", label: "Help", active: false },
        { href: "/agent-spec", label: "AI agent", active: false },
      ];

  return (
    <header className="border-b border-[var(--hira-border)] bg-[var(--hira-surface)]">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-5">
          <button
            ref={mobileMenuTriggerRef}
            type="button"
            aria-label={
              mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"
            }
            aria-expanded={mobileMenuOpen}
            aria-controls="opportunities-mobile-nav"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 text-xs font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)] lg:hidden cursor-pointer"
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Menu</span>
          </button>

          <Link
            href={isAuthed ? "/dashboard" : "/"}
            aria-label={isAuthed ? "Hira dashboard" : "Hira home"}
            className="inline-flex min-h-11 shrink-0 items-center"
          >
            <HiraLogo size={28} priority />
          </Link>

          <nav
            aria-label="Primary"
            className="hidden items-center gap-4 lg:flex"
          >
            {workspaceNavLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center whitespace-nowrap text-sm transition-colors",
                  item.active
                    ? "font-semibold text-[var(--hira-ink)]"
                    : "font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isAuthed && sessionMode ? (
            <Link
              href="/dashboard"
              title="Active workspace mode"
              className="hidden min-h-11 items-center rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] xl:inline-flex"
            >
              {sessionMode.mode === "COMPANY" ? "Company mode" : "Talent mode"}
            </Link>
          ) : null}

          <ThemeToggle variant="compact" className="hidden md:inline-flex" />

          {isAuthed ? (
            <Link
              href="/send"
              className="hidden min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 text-xs font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)] sm:inline-flex lg:hidden"
            >
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              Wallet
            </Link>
          ) : (
            <Link
              href={`/auth?returnTo=${encodeURIComponent(returnTo)}`}
              className="hidden min-h-11 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)] sm:inline-flex"
            >
              Sign in
            </Link>
          )}

          {activeRoute !== "new" ? (
            <Link
              href="/opportunities/new"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3 py-2 text-sm font-medium text-[var(--hira-cta-text)] transition-colors hover:bg-[var(--hira-cta-hover)] sm:px-4"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">Post</span>
              <span className="hidden sm:inline">Post opportunity</span>
            </Link>
          ) : null}
        </div>
      </div>

      {mobileMenuOpen ? (
        <nav
          id="opportunities-mobile-nav"
          aria-label="Mobile navigation"
          className="border-t border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 py-3 lg:hidden"
        >
          {isAuthed && sessionMode ? (
            <div className="mb-2.5 flex items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 py-2 text-xs">
              <span className="text-[var(--hira-ink-muted)]">Workspace mode</span>
              <span className="font-semibold text-[var(--hira-ink)]">
                {sessionMode.mode === "COMPANY" ? "Company" : "Talent"}
              </span>
            </div>
          ) : null}

          <ul className="space-y-1">
            {workspaceNavLinks.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={item.active ? "page" : undefined}
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    "flex min-h-11 items-center justify-between rounded-[var(--hira-radius-control)] border px-3 text-sm transition-colors",
                    item.active
                      ? "border-[var(--hira-border)] bg-[var(--hira-subtle)] font-semibold text-[var(--hira-ink)]"
                      : "border-transparent font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)]/70 hover:text-[var(--hira-ink)]"
                  )}
                >
                  <span>{item.label}</span>
                  {item.active ? (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[var(--hira-accent)]"
                      aria-hidden="true"
                    />
                  ) : null}
                </Link>
              </li>
            ))}
            {isAuthed ? (
              <li>
                <Link
                  href="/settings"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-transparent px-3 text-sm font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)]/70 hover:text-[var(--hira-ink)]"
                >
                  Settings
                </Link>
              </li>
            ) : null}
          </ul>

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--hira-border)] pt-3">
            {!isAuthed ? (
              <Link
                href={`/auth?returnTo=${encodeURIComponent(returnTo)}`}
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3.5 py-2 text-sm font-medium text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)] sm:hidden"
              >
                Sign in
              </Link>
            ) : null}
            <ThemeToggle variant="compact" className="flex-1 justify-center" />
          </div>
        </nav>
      ) : null}
    </header>
  );
}

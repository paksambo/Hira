"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  Bot,
  Briefcase,
  Check,
  Copy,
  FilePlus2,
  FileText,
  LayoutGrid,
  LogOut,
  Menu,
  Plus,
  Receipt,
  Send,
  Settings,
  Wallet,
  X,
} from "lucide-react";
import { HiraLogo } from "@/components/ui/hira-logo";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import {
  WorkspaceProvider,
  useWorkspace,
} from "@/components/workspace/workspace-context";
import type { UserMode } from "@/db/schema";
import { cn } from "@/lib/utils";

interface NavItem {
  readonly label: string;
  readonly href: string;
  readonly matchPath: string;
  readonly icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  readonly label: string;
  readonly items: readonly NavItem[];
}

const TALENT_NAV_GROUPS: readonly NavGroup[] = [
  {
    label: "Workspace",
    items: [
      { label: "Overview", href: "/dashboard", matchPath: "/dashboard", icon: LayoutGrid },
      { label: "Opportunities", href: "/opportunities", matchPath: "/opportunities", icon: Briefcase },
    ],
  },
  {
    label: "Finance",
    items: [
      { label: "My Invoices", href: "/invoices", matchPath: "/invoices", icon: FileText },
      { label: "Transactions", href: "/transactions", matchPath: "/transactions", icon: ArrowLeftRight },
    ],
  },
  {
    label: "Account",
    items: [
      { label: "Settings", href: "/settings", matchPath: "/settings", icon: Settings },
    ],
  },
];

const COMPANY_NAV_GROUPS: readonly NavGroup[] = [
  {
    label: "Workspace",
    items: [
      { label: "Overview", href: "/dashboard", matchPath: "/dashboard", icon: LayoutGrid },
      { label: "Post Opportunity", href: "/opportunities/new", matchPath: "/opportunities/new", icon: FilePlus2 },
      { label: "Opportunities", href: "/opportunities", matchPath: "/opportunities", icon: Briefcase },
    ],
  },
  {
    label: "Finance",
    items: [
      { label: "Direct Send", href: "/send", matchPath: "/send", icon: Send },
      { label: "Payables", href: "/invoices?tab=payables", matchPath: "/invoices", icon: FileText },
      { label: "Transactions & Receipts", href: "/transactions", matchPath: "/transactions", icon: Receipt },
    ],
  },
  {
    label: "Account",
    items: [
      { label: "Settings", href: "/settings", matchPath: "/settings", icon: Settings },
    ],
  },
];

function formatShortAddress(address: string): string {
  if (!address || address.length < 10) return "Wallet pending";
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { user, activeMode, setActiveMode, logout } = useWorkspace();
  const [copiedWallet, setCopiedWallet] = useState(false);

  const navGroups =
    activeMode === "TALENT" ? TALENT_NAV_GROUPS : COMPANY_NAV_GROUPS;

  async function handleCopyWallet() {
    if (!user.walletAddress) return;
    try {
      await navigator.clipboard.writeText(user.walletAddress);
      setCopiedWallet(true);
      setTimeout(() => setCopiedWallet(false), 1800);
    } catch {
      // Clipboard may be unavailable in non-secure contexts.
    }
  }

  function isItemActive(item: NavItem): boolean {
    if (item.matchPath === "/opportunities/new") {
      return pathname === "/opportunities/new";
    }
    if (item.matchPath === "/opportunities") {
      return (
        pathname === "/opportunities" ||
        (pathname.startsWith("/opportunities/") &&
          pathname !== "/opportunities/new")
      );
    }
    if (item.matchPath === "/invoices") {
      return pathname === "/invoices" || pathname.startsWith("/invoices/");
    }
    return pathname === item.matchPath;
  }

  function renderModeButton(mode: UserMode, label: string) {
    const active = activeMode === mode;
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={() => setActiveMode(mode)}
        className={cn(
          "flex min-h-11 items-center justify-center rounded-[6px] px-2.5 text-xs font-medium transition-colors cursor-pointer",
          active
            ? "bg-[var(--hira-surface)] text-[var(--hira-ink)] shadow-xs font-semibold"
            : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
        )}
      >
        {label}
      </button>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="px-4 pt-5 pb-4">
        <Link
          href="/dashboard"
          aria-label="Hira dashboard"
          onClick={onNavigate}
          className="inline-flex min-h-11 min-w-11 items-center"
        >
          <HiraLogo size={32} priority />
        </Link>

        <div
          role="group"
          aria-label="Workspace mode"
          className="mt-3 grid grid-cols-2 gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-subtle)] p-1"
        >
          {renderModeButton("TALENT", "Talent")}
          {renderModeButton("COMPANY", "Company")}
        </div>

        <Link
          href="/invoices/new"
          onClick={onNavigate}
          className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2.5 text-sm font-medium text-[var(--hira-cta-text)] transition-colors hover:bg-[var(--hira-cta-hover)]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Invoice
        </Link>
      </div>

      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-3 py-2 space-y-4">
        {navGroups.map((group) => (
          <div key={group.label}>
            <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
              {group.label}
            </p>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isItemActive(item);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-11 items-center gap-3 rounded-[var(--hira-radius-control)] border-l-2 px-3 py-2 text-sm transition-colors",
                        active
                          ? "border-[var(--hira-ink)] bg-[var(--hira-subtle)] font-semibold text-[var(--hira-ink)]"
                          : "border-transparent font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)]/70 hover:text-[var(--hira-ink)]"
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          active ? "text-[var(--hira-ink)]" : "text-[var(--hira-ink-muted)]"
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-[var(--hira-border)] p-4 space-y-2">
        <button
          type="button"
          onClick={handleCopyWallet}
          disabled={!user.walletAddress}
          title={user.walletAddress || "Account address pending"}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 py-1.5 text-xs text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)] cursor-pointer disabled:cursor-default disabled:opacity-60"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Wallet className="h-3.5 w-3.5 shrink-0 text-[var(--hira-ink-muted)]" aria-hidden="true" />
            <span className="tabular-money truncate font-medium">
              {formatShortAddress(user.walletAddress)}
            </span>
          </span>
          {user.walletAddress ? (
            copiedWallet ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-[var(--hira-accent)]" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--hira-ink-muted)]" aria-hidden="true" />
            )
          ) : null}
        </button>

        <div className="flex items-center justify-between gap-2 text-xs">
          <Link
            href="/settings?tab=agent"
            onClick={onNavigate}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] px-2 font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
          >
            <Bot className="h-3.5 w-3.5 text-[var(--hira-ink-muted)]" aria-hidden="true" />
            Connect Agent
          </Link>

          <Link
            href="/settings?tab=telegram"
            onClick={onNavigate}
            title={
              user.telegramConnected
                ? "Telegram alerts connected"
                : "Connect Telegram alerts"
            }
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] px-2 text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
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
            <span>Telegram</span>
          </Link>
        </div>

        <ThemeToggle variant="compact" className="w-full justify-start" />

        <button
          type="button"
          onClick={() => void logout()}
          className="flex min-h-11 w-full items-center gap-2 rounded-[var(--hira-radius-control)] px-2.5 py-2 text-xs font-medium text-[var(--hira-ink-secondary)] transition-colors hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)] cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign out
        </button>
      </div>
    </div>
  );
}

function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { activeMode } = useWorkspace();
  const [mobileOpen, setMobileOpen] = useState(false);

  const openTriggerRef = useRef<HTMLButtonElement>(null);
  const closeTriggerRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeTriggerRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
        openTriggerRef.current?.focus();
        return;
      }

      if (event.key === "Tab" && drawerRef.current) {
        const focusables = drawerRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (event.shiftKey) {
          if (document.activeElement === first || !drawerRef.current.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last || !drawerRef.current.contains(document.activeElement)) {
            event.preventDefault();
            first.focus();
          }
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileOpen]);

  function closeDrawer() {
    setMobileOpen(false);
    openTriggerRef.current?.focus();
  }

  return (
    <div className="min-h-dvh bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />

      {/* Desktop fixed 240px sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[240px] lg:flex-col lg:border-r lg:border-[var(--hira-border)] lg:bg-[var(--hira-surface)]">
        <SidebarBody />
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 lg:hidden">
        <div className="flex items-center gap-2.5">
          <button
            ref={openTriggerRef}
            type="button"
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            aria-controls="workspace-mobile-drawer"
            onClick={() => setMobileOpen(true)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)] cursor-pointer"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link
            href="/dashboard"
            aria-label="Hira dashboard"
            className="inline-flex min-h-11 min-w-11 items-center"
          >
            <HiraLogo size={28} />
          </Link>
        </div>

        <Link
          href={activeMode === "COMPANY" ? "/opportunities/new" : "/invoices/new"}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {activeMode === "COMPANY" ? "Post Opportunity" : "New Invoice"}
        </Link>
      </header>

      {/* Mobile slide-over drawer */}
      {mobileOpen ? (
        <div
          id="workspace-mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation"
          className="fixed inset-0 z-50 flex lg:hidden"
        >
          <div
            onClick={closeDrawer}
            className="fixed inset-0 bg-[var(--hira-backdrop)] backdrop-blur-[1px]"
            aria-hidden="true"
          />
          <div
            ref={drawerRef}
            className="relative z-10 flex h-dvh w-[min(280px,82dvw)] flex-col border-r border-[var(--hira-border)] bg-[var(--hira-surface)]"
          >
            <div className="flex items-center justify-end px-3 pt-3">
              <button
                ref={closeTriggerRef}
                type="button"
                aria-label="Close navigation menu"
                onClick={closeDrawer}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--hira-radius-control)] text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)] cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <SidebarBody onNavigate={() => setMobileOpen(false)} />
            </div>
          </div>
        </div>
      ) : null}

      {/* Main workspace content */}
      <div className="flex min-h-dvh flex-col lg:pl-[240px]">
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>

        <footer className="border-t border-[var(--hira-border)] bg-[var(--hira-surface)]">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <Link
                href="/dashboard"
                aria-label="Hira dashboard"
                className="inline-flex min-h-11 min-w-11 items-center"
              >
                <HiraLogo size={24} />
              </Link>
              <p className="text-xs text-[var(--hira-ink-muted)]">
                Hira Workspace · Non-custodial settlement at a flat 0.3% fee.
              </p>
            </div>

            <nav
              aria-label="Footer"
              className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-medium text-[var(--hira-ink-secondary)]"
            >
              <Link
                href="/opportunities"
                className="inline-flex min-h-11 items-center hover:text-[var(--hira-ink)] hover:underline"
              >
                Opportunities
              </Link>
              <Link
                href="/settings"
                className="inline-flex min-h-11 items-center hover:text-[var(--hira-ink)] hover:underline"
              >
                Settings
              </Link>
              <a
                href="/skill.md"
                className="inline-flex min-h-11 items-center hover:text-[var(--hira-ink)] hover:underline"
              >
                Agent Spec (SKILL.md)
              </a>
            </nav>
          </div>
        </footer>
      </div>
    </div>
  );
}

export default function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <WorkspaceProvider>
      <WorkspaceShell>{children}</WorkspaceShell>
    </WorkspaceProvider>
  );
}

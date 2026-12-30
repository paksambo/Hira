"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  Briefcase,
  FileText,
  LayoutGrid,
  LogOut,
  Menu,
  Plus,
  Receipt,
  Settings,
  Shield,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { CopyButton } from "@/components/ui/copy-button";
import { HiraLogo } from "@/components/ui/hira-logo";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { DepositDialog } from "@/components/workspace/deposit-dialog";
import {
  WorkspaceProvider,
  useWorkspace,
} from "@/components/workspace/workspace-context";
import type { UserMode } from "@/db/schema";
import { formatShortWallet } from "@/lib/privy-wallet";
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
      { label: "Escrows", href: "/escrows", matchPath: "/escrows", icon: ShieldCheck },
      { label: "My invoices", href: "/invoices", matchPath: "/invoices", icon: FileText },
      { label: "Wallet & Send", href: "/send", matchPath: "/send", icon: Wallet },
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
      { label: "Opportunities", href: "/opportunities", matchPath: "/opportunities", icon: Briefcase },
    ],
  },
  {
    label: "Finance",
    items: [
      { label: "Escrows", href: "/escrows", matchPath: "/escrows", icon: ShieldCheck },
      { label: "Wallet & Send", href: "/send", matchPath: "/send", icon: Wallet },
      { label: "Payables", href: "/invoices?tab=payables", matchPath: "/invoices", icon: FileText },
      { label: "Transactions", href: "/transactions", matchPath: "/transactions", icon: Receipt },
    ],
  },
  {
    label: "Account",
    items: [
      { label: "Settings", href: "/settings", matchPath: "/settings", icon: Settings },
    ],
  },
];

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const {
    user,
    activeMode,
    setActiveMode,
    logout,
    openDeposit,
    isEmbeddedWallet,
  } = useWorkspace();

  const baseNavGroups =
    activeMode === "TALENT" ? TALENT_NAV_GROUPS : COMPANY_NAV_GROUPS;
  const navGroups: readonly NavGroup[] = user.internalRole
    ? baseNavGroups.map((group) =>
        group.label === "Account"
          ? {
              ...group,
              items: [
                ...group.items,
                {
                  label: "Internal console",
                  href: "/internal",
                  matchPath: "/internal",
                  icon: Shield,
                },
              ],
            }
          : group
      )
    : baseNavGroups;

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
    if (item.matchPath === "/escrows") {
      return pathname === "/escrows" || pathname.startsWith("/escrows/");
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

  const primaryCtaHref =
    activeMode === "COMPANY" ? "/opportunities/new" : "/invoices/new";
  const primaryCtaLabel =
    activeMode === "COMPANY" ? "Post opportunity" : "New invoice";

  return (
    <div className="flex h-full flex-col">
      <div className="px-4 pt-5 pb-4">
        <Link
          href="/dashboard"
          aria-label="Hira dashboard"
          onClick={onNavigate}
          className="inline-flex min-h-11 items-center"
        >
          <HiraLogo size={26} priority />
        </Link>

        <div
          role="group"
          aria-label="Workspace mode"
          className="mt-3 grid grid-cols-2 gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-subtle)] p-1"
        >
          {renderModeButton("TALENT", "Talent")}
          {renderModeButton("COMPANY", "Company")}
        </div>

        <Link
          href={primaryCtaHref}
          onClick={onNavigate}
          className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2.5 text-sm font-medium text-[var(--hira-cta-text)] transition-colors hover:bg-[var(--hira-cta-hover)]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {primaryCtaLabel}
        </Link>
      </div>

      <nav
        aria-label="Workspace navigation"
        className="flex-1 overflow-y-auto px-3 py-2 space-y-4"
      >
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
                        "flex min-h-11 items-center justify-between gap-2 rounded-[var(--hira-radius-control)] border px-3 py-2 text-sm transition-colors",
                        active
                          ? "border-[var(--hira-border)] bg-[var(--hira-subtle)] font-semibold text-[var(--hira-ink)]"
                          : "border-transparent font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)]/70 hover:text-[var(--hira-ink)]"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Icon
                          className={cn(
                            "h-4 w-4 shrink-0",
                            active
                              ? "text-[var(--hira-ink)]"
                              : "text-[var(--hira-ink-muted)]"
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {active ? (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--hira-accent)]"
                          aria-hidden="true"
                        />
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-[var(--hira-border)] p-3 space-y-2.5">
        <div className="hira-vault rounded-[var(--hira-radius-control)] border p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <CopyButton
              variant="unstyled"
              value={user.walletAddress ?? ""}
              disabled={!user.walletAddress}
              title={user.walletAddress || "Account address pending"}
              aria-label={
                user.walletAddress
                  ? `Copy wallet address ${formatShortWallet(user.walletAddress)}`
                  : "Account address pending"
              }
              copiedAnnouncement="Wallet address copied to clipboard."
              icon={user.walletAddress ? "default" : "none"}
              iconPosition="right"
              iconClassName="h-3 w-3 text-[var(--hira-vault-muted)]"
              copiedIconClassName="h-3 w-3 text-[var(--hira-promo-accent)]"
              className="min-w-0 flex-1 rounded-[6px] px-1.5 text-xs text-[var(--hira-vault-fg)] transition-colors hover:bg-[var(--hira-vault-surface)]"
            >
              <Wallet
                className="h-3.5 w-3.5 shrink-0 text-[var(--hira-promo-accent)]"
                aria-hidden="true"
              />
              <span className="tabular-money truncate font-medium">
                {formatShortWallet(user.walletAddress)}
              </span>
            </CopyButton>
            <span className="shrink-0 rounded-[var(--hira-radius-pill)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-2 py-0.5 text-xs font-medium text-[var(--hira-vault-muted)]">
              {isEmbeddedWallet ? "Built-in" : "External"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                onNavigate?.();
                openDeposit();
              }}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[6px] bg-[var(--hira-promo-cta-bg)] px-2 text-xs font-semibold text-[var(--hira-promo-cta-fg)] transition-colors hover:bg-[var(--hira-promo-cta-hover)]"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
              Deposit
            </button>

            <Link
              href="/settings?tab=wallet"
              onClick={onNavigate}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[6px] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-2 text-xs font-medium text-[var(--hira-vault-fg)] transition-colors hover:border-[var(--hira-promo-accent)]"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Security
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <ThemeToggle
            variant="compact"
            className="w-full justify-center px-2"
          />
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-2 text-xs font-medium text-[var(--hira-ink-secondary)] transition-colors hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { activeMode, openDeposit } = useWorkspace();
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
          if (
            document.activeElement === first ||
            !drawerRef.current.contains(document.activeElement)
          ) {
            event.preventDefault();
            last.focus();
          }
        } else {
          if (
            document.activeElement === last ||
            !drawerRef.current.contains(document.activeElement)
          ) {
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

      <aside
        inert={mobileOpen || undefined}
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[240px] lg:flex-col lg:border-r lg:border-[var(--hira-border)] lg:bg-[var(--hira-surface)]"
      >
        <SidebarBody />
      </aside>

      <header
        inert={mobileOpen || undefined}
        className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 sm:px-4 lg:hidden"
      >
        <div className="flex min-w-0 items-center gap-2">
          <button
            ref={openTriggerRef}
            type="button"
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            aria-controls="workspace-mobile-drawer"
            onClick={() => setMobileOpen(true)}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] text-[var(--hira-ink)] hover:bg-[var(--hira-subtle)] cursor-pointer"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link
            href="/dashboard"
            aria-label="Hira dashboard"
            className="inline-flex min-h-11 shrink-0 items-center"
          >
            <HiraLogo size={22} />
          </Link>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label="Deposit funds"
            onClick={() => openDeposit()}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-bg)] px-2.5 py-2 text-xs font-semibold text-[var(--hira-accent-fg)] hover:bg-[var(--hira-accent-hover)] min-[390px]:px-3"
          >
            <ArrowDownToLine className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden min-[390px]:inline">Deposit</span>
          </button>
          <Link
            href={activeMode === "COMPANY" ? "/opportunities/new" : "/invoices/new"}
            aria-label={
              activeMode === "COMPANY" ? "Post opportunity" : "Create new invoice"
            }
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3 py-2 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="min-[420px]:hidden">
              {activeMode === "COMPANY" ? "Post" : "New"}
            </span>
            <span className="hidden min-[420px]:inline sm:hidden">
              {activeMode === "COMPANY" ? "Post" : "New invoice"}
            </span>
            <span className="hidden sm:inline">
              {activeMode === "COMPANY" ? "Post opportunity" : "New invoice"}
            </span>
          </Link>
        </div>
      </header>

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

      <div
        inert={mobileOpen || undefined}
        className="flex min-h-dvh flex-col lg:pl-[240px]"
      >
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>

        <footer className="border-t border-[var(--hira-border)] bg-[var(--hira-surface)]">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <Link
                href="/dashboard"
                aria-label="Hira dashboard"
                className="inline-flex min-h-11 items-center"
              >
                <HiraLogo size={22} />
              </Link>
              <p className="text-xs text-[var(--hira-ink-muted)]">
                Non-custodial settlement: 0% direct transfers · 0.3% swaps &amp; bridges.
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
                href="/settings?tab=wallet"
                className="inline-flex min-h-11 items-center hover:text-[var(--hira-ink)] hover:underline"
              >
                Wallet &amp; security
              </Link>
              <Link
                href="/help"
                className="inline-flex min-h-11 items-center hover:text-[var(--hira-ink)] hover:underline"
              >
                Help
              </Link>
              <Link
                href="/terms"
                className="inline-flex min-h-11 items-center hover:text-[var(--hira-ink)] hover:underline"
              >
                Terms
              </Link>
              <Link
                href="/privacy"
                className="inline-flex min-h-11 items-center hover:text-[var(--hira-ink)] hover:underline"
              >
                Privacy
              </Link>
              <Link
                href="/agent-spec"
                className="inline-flex min-h-11 items-center hover:text-[var(--hira-ink)] hover:underline"
              >
                AI agent spec
              </Link>
            </nav>
          </div>
        </footer>
      </div>

      <DepositDialog returnFocusTo={openTriggerRef} />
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

"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Download,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  RefreshCw,
  Shield,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { useWalletAuthStatus } from "@/app/providers";
import { AuditPanel, type AuditLogRow } from "@/components/internal/audit-panel";
import { BusinessPanel } from "@/components/internal/business-panel";
import { GrowthPanel } from "@/components/internal/growth-panel";
import { RoleBadge } from "@/components/internal/internal-charts";
import { MarketingPanel } from "@/components/internal/marketing-panel";
import { OperationsPanel } from "@/components/internal/operations-panel";
import { OverviewPanel } from "@/components/internal/overview-panel";
import {
  RolesPanel,
  type RolesPayload,
} from "@/components/internal/roles-panel";
import { Button } from "@/components/ui/button";
import { HiraLogo } from "@/components/ui/hira-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import type {
  InternalMemberStatus,
  InternalRole,
  OpportunityStatus,
} from "@/db/schema";
import type {
  BusinessMetricsPayload,
  GrowthMetricsPayload,
  InternalMetricsPayload,
  MarketingMetricsPayload,
  OperationsMetricsPayload,
  OverviewMetricsPayload,
} from "@/lib/internal-metrics";
import {
  INTERNAL_TIME_RANGES,
  type InternalMetricsDomain,
  type InternalScope,
  type InternalTab,
  type InternalTimeRange,
} from "@/lib/internal-rbac";
import { formatShortWallet } from "@/lib/privy-wallet";
import { cn } from "@/lib/utils";

interface InternalIdentity {
  readonly userId: string;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly walletAddress: string;
  readonly role: InternalRole;
  readonly roleLabel: string;
  readonly roleDescription: string;
  readonly source: "env_bootstrap" | "database";
  readonly defaultTab: InternalTab;
  readonly scopes: readonly InternalScope[];
  readonly allowedDomains: readonly InternalMetricsDomain[];
  readonly allowedTabs: readonly InternalTab[];
  readonly manageableRoles: readonly InternalRole[];
}

const TAB_META: Record<
  InternalTab,
  {
    readonly label: string;
    readonly heading: string;
    readonly subtitle: string;
    readonly group: "Monitoring" | "Administration";
    readonly icon: React.ComponentType<{ className?: string }>;
  }
> = {
  overview: {
    label: "Executive Overview",
    heading: "Executive Overview",
    subtitle:
      "Cross-domain platform pulse: settlement volume, fees, adoption, and operational alerts.",
    group: "Monitoring",
    icon: LayoutDashboard,
  },
  operations: {
    label: "Operations",
    heading: "Operations & Moderation",
    subtitle:
      "Payment attempt health, opportunity moderation, and account directory.",
    group: "Monitoring",
    icon: Activity,
  },
  business: {
    label: "Business",
    heading: "Business & Revenue",
    subtitle:
      "GMV, 0.3% swap/bridge fee revenue, settlement networks, and invoice economics.",
    group: "Monitoring",
    icon: BarChart3,
  },
  growth: {
    label: "Growth",
    heading: "Growth & Funnel",
    subtitle:
      "Onboarding funnel, weekly retention cohorts, marketplace conversion, and Agent/TG stickiness.",
    group: "Monitoring",
    icon: TrendingUp,
  },
  marketing: {
    label: "Marketing",
    heading: "Marketing & Supply",
    subtitle:
      "PII-free acquisition velocity, job board syndication channels, and trending demand tags.",
    group: "Monitoring",
    icon: Megaphone,
  },
  roles: {
    label: "Role Access",
    heading: "Internal Role Access",
    subtitle:
      "Manage scoped access across Owner, Admin, Business, Growth, and Marketing.",
    group: "Administration",
    icon: Users,
  },
  audit: {
    label: "Audit Log",
    heading: "Internal Audit Trail",
    subtitle:
      "Immutable timeline of operational changes, role updates, and report exports.",
    group: "Administration",
    icon: History,
  },
};

function isMetricsTab(tab: InternalTab): tab is InternalMetricsDomain {
  return (
    tab === "overview" ||
    tab === "operations" ||
    tab === "business" ||
    tab === "growth" ||
    tab === "marketing"
  );
}

function InternalConsoleInner() {
  const router = useRouter();
  const { ready, authenticated, getAccessToken, logout } = usePrivy();

  const [identity, setIdentity] = useState<InternalIdentity | null>(null);
  const [authState, setAuthState] = useState<
    "loading" | "authorized" | "forbidden" | "error"
  >("loading");
  const [authMessage, setAuthMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<InternalTab>("overview");
  const [range, setRange] = useState<InternalTimeRange>("30d");
  const [mobileOpen, setMobileOpen] = useState(false);

  const [opsSearch, setOpsSearch] = useState("");
  const [opsStatus, setOpsStatus] = useState("ALL");
  const [opsOrigin, setOpsOrigin] = useState("ALL");

  const [auditAction, setAuditAction] = useState("ALL");
  const [auditRole, setAuditRole] = useState("ALL");

  const [metricsData, setMetricsData] = useState<InternalMetricsPayload | null>(
    null
  );
  const [rolesData, setRolesData] = useState<RolesPayload | null>(null);
  const [auditData, setAuditData] = useState<readonly AuditLogRow[] | null>(
    null
  );
  const [panelLoading, setPanelLoading] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const authFetch = useCallback(
    async (url: string, init?: RequestInit): Promise<Response> => {
      const token = await getAccessToken();
      if (!token) {
        router.replace(`/auth?returnTo=${encodeURIComponent("/internal")}`);
        throw new Error("Session expired. Please sign in again.");
      }
      const headers = new Headers(init?.headers);
      headers.set("Authorization", `Bearer ${token}`);
      return fetch(url, { ...init, headers, cache: "no-store" });
    },
    [getAccessToken, router]
  );

  const loadIdentity = useCallback(async () => {
    setAuthState("loading");
    setAuthMessage(null);
    try {
      const res = await authFetch("/api/internal/me");
      if (res.status === 401) {
        router.replace(`/auth?returnTo=${encodeURIComponent("/internal")}`);
        return;
      }
      const json = (await res.json()) as {
        internal?: InternalIdentity;
        error?: string;
      };
      if (res.status === 403) {
        setAuthState("forbidden");
        setAuthMessage(
          json.error ??
            "Your account does not have an active internal monitoring role."
        );
        return;
      }
      if (!res.ok || !json.internal) {
        throw new Error(json.error ?? "Unable to verify internal access.");
      }
      setIdentity(json.internal);
      setActiveTab((prev) =>
        json.internal!.allowedTabs.includes(prev)
          ? prev
          : json.internal!.defaultTab
      );
      setAuthState("authorized");
    } catch (err) {
      setAuthState("error");
      setAuthMessage(
        err instanceof Error ? err.message : "Unable to load internal console."
      );
    }
  }, [authFetch, router]);

  useEffect(() => {
    if (!ready) return;
    if (!authenticated) {
      router.replace(`/auth?returnTo=${encodeURIComponent("/internal")}`);
      return;
    }
    void loadIdentity();
  }, [ready, authenticated, loadIdentity, router]);

  const loadActivePanel = useCallback(async () => {
    if (!identity) return;
    if (!identity.allowedTabs.includes(activeTab)) return;

    setPanelLoading(true);
    setPanelError(null);
    try {
      if (isMetricsTab(activeTab)) {
        const params = new URLSearchParams({
          domain: activeTab,
          range,
        });
        if (activeTab === "operations") {
          if (opsSearch.trim()) params.set("search", opsSearch.trim());
          if (opsStatus !== "ALL") params.set("status", opsStatus);
          if (opsOrigin !== "ALL") params.set("origin", opsOrigin);
        }
        const res = await authFetch(`/api/internal/metrics?${params.toString()}`);
        const json = (await res.json()) as InternalMetricsPayload & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error ?? "Unable to load domain metrics.");
        }
        setMetricsData(json);
      } else if (activeTab === "roles") {
        const res = await authFetch("/api/internal/roles");
        const json = (await res.json()) as RolesPayload & { error?: string };
        if (!res.ok) {
          throw new Error(json.error ?? "Unable to load internal role roster.");
        }
        setRolesData(json);
      } else if (activeTab === "audit") {
        const params = new URLSearchParams();
        if (auditAction !== "ALL") params.set("action", auditAction);
        if (auditRole !== "ALL") params.set("role", auditRole);
        const res = await authFetch(`/api/internal/audit?${params.toString()}`);
        const json = (await res.json()) as {
          logs?: AuditLogRow[];
          error?: string;
        };
        if (!res.ok || !json.logs) {
          throw new Error(json.error ?? "Unable to load audit logs.");
        }
        setAuditData(json.logs);
      }
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : "Failed to load data."
      );
    } finally {
      setPanelLoading(false);
    }
  }, [
    identity,
    activeTab,
    range,
    opsSearch,
    opsStatus,
    opsOrigin,
    auditAction,
    auditRole,
    authFetch,
  ]);

  useEffect(() => {
    if (authState !== "authorized" || !identity) return;
    void loadActivePanel();
  }, [authState, identity, loadActivePanel]);

  async function handleExportCsv() {
    if (!isMetricsTab(activeTab)) return;
    setExporting(true);
    setPanelError(null);
    try {
      const res = await authFetch(
        `/api/internal/export?domain=${activeTab}&range=${range}`
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Unable to export CSV.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `hira-internal-${activeTab}-${range}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : "CSV export failed.");
    } finally {
      setExporting(false);
    }
  }

  async function handleModerateOpportunity(
    opportunityId: string,
    status: OpportunityStatus,
    reason: string
  ) {
    const res = await authFetch(`/api/internal/opportunities/${opportunityId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, reason }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      throw new Error(json.error ?? "Unable to moderate opportunity.");
    }
    await loadActivePanel();
  }

  async function handleAssignRole(payload: {
    email?: string;
    walletAddress?: string;
    role: InternalRole;
    notes?: string;
  }) {
    const res = await authFetch("/api/internal/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      throw new Error(json.error ?? "Unable to assign role.");
    }
    await loadActivePanel();
  }

  async function handleUpdateMember(
    memberId: string,
    payload: { role?: InternalRole; status?: InternalMemberStatus }
  ) {
    const res = await authFetch(`/api/internal/roles/${memberId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      throw new Error(json.error ?? "Unable to update member.");
    }
    await loadActivePanel();
  }

  if (authState === "loading") {
    return (
      <div className="min-h-dvh bg-[var(--hira-canvas)] p-6">
        <div className="mx-auto max-w-6xl space-y-6">
          <Skeleton className="h-10 w-56" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  if (authState === "forbidden") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--hira-canvas)] px-4">
        <main className="hira-card w-full max-w-md rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] text-[var(--hira-status-error-fg)]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="font-display mt-4 text-lg font-bold text-[var(--hira-ink)]">
            Restricted internal console
          </h1>
          <p className="mt-2 text-sm text-[var(--hira-ink-secondary)]">
            {authMessage}
          </p>
          <p className="mt-3 text-xs text-[var(--hira-ink-muted)]">
            Ask a Hira Owner or Admin to assign your email or wallet to one of
            the internal roles (Owner, Admin, Business, Growth, Marketing).
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link
              href="/dashboard"
              className="inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Workspace
            </Link>
            <Button variant="outline" onClick={() => void logout()}>
              Sign out
            </Button>
          </div>
        </main>
      </div>
    );
  }

  if (authState === "error" || !identity) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--hira-canvas)] px-4">
        <main className="hira-card w-full max-w-md rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6">
          <div className="flex items-start gap-2.5 text-sm text-[var(--hira-status-error-fg)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <h1 className="font-display text-base font-semibold">
                Internal console unavailable
              </h1>
              <p className="mt-1 text-[var(--hira-ink-secondary)]">
                {authMessage ?? "Please try again."}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            className="mt-4"
            onClick={() => void loadIdentity()}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </Button>
        </main>
      </div>
    );
  }

  const monitoringTabs = identity.allowedTabs.filter(
    (t) => TAB_META[t].group === "Monitoring"
  );
  const adminTabs = identity.allowedTabs.filter(
    (t) => TAB_META[t].group === "Administration"
  );
  const currentMeta = TAB_META[activeTab];
  const canModerate = identity.scopes.includes("action:opportunities.moderate");

  function renderSidebar(onSelect?: () => void) {
    if (!identity) return null;
    return (
      <div className="flex h-full flex-col">
        <div className="px-4 pt-5 pb-4">
          <div className="flex items-center justify-between gap-2">
            <Link
              href="/internal"
              className="inline-flex min-h-11 items-center gap-2"
              onClick={onSelect}
            >
              <HiraLogo size={24} priority />
              <span className="rounded-[6px] border border-[var(--hira-border)] bg-[var(--hira-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[var(--hira-ink-secondary)] uppercase">
                Internal
              </span>
            </Link>
          </div>

          <div className="hira-vault mt-3 rounded-[var(--hira-radius-control)] border p-3">
            <div className="flex items-center justify-between gap-2">
              <RoleBadge role={identity.role} />
              <span className="font-mono text-[10px] text-[var(--hira-vault-muted)] uppercase">
                {identity.source === "env_bootstrap" ? "Bootstrap" : "RBAC"}
              </span>
            </div>
            <p className="mt-2 truncate text-xs font-medium text-[var(--hira-vault-fg)]">
              {identity.displayName || identity.email || formatShortWallet(identity.walletAddress)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--hira-vault-muted)]">
              {identity.allowedDomains.length} domain
              {identity.allowedDomains.length === 1 ? "" : "s"} ·{" "}
              {identity.scopes.length} scopes
            </p>
          </div>
        </div>

        <nav
          aria-label="Internal navigation"
          className="flex-1 space-y-4 overflow-y-auto px-3 py-2"
        >
          {monitoringTabs.length > 0 ? (
            <div>
              <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
                Monitoring
              </p>
              <ul className="space-y-1">
                {monitoringTabs.map((tab) => {
                  const meta = TAB_META[tab];
                  const Icon = meta.icon;
                  const active = activeTab === tab;
                  return (
                    <li key={tab}>
                      <button
                        type="button"
                        aria-current={active ? "page" : undefined}
                        onClick={() => {
                          setActiveTab(tab);
                          onSelect?.();
                        }}
                        className={cn(
                          "flex min-h-11 w-full items-center justify-between gap-2 rounded-[var(--hira-radius-control)] border px-3 py-2 text-left text-sm transition-colors",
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
                          <span className="truncate">{meta.label}</span>
                        </span>
                        {active ? (
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--hira-accent)]"
                            aria-hidden="true"
                          />
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {adminTabs.length > 0 ? (
            <div>
              <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
                Administration
              </p>
              <ul className="space-y-1">
                {adminTabs.map((tab) => {
                  const meta = TAB_META[tab];
                  const Icon = meta.icon;
                  const active = activeTab === tab;
                  return (
                    <li key={tab}>
                      <button
                        type="button"
                        aria-current={active ? "page" : undefined}
                        onClick={() => {
                          setActiveTab(tab);
                          onSelect?.();
                        }}
                        className={cn(
                          "flex min-h-11 w-full items-center justify-between gap-2 rounded-[var(--hira-radius-control)] border px-3 py-2 text-left text-sm transition-colors",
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
                          <span className="truncate">{meta.label}</span>
                        </span>
                        {active ? (
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--hira-accent)]"
                            aria-hidden="true"
                          />
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </nav>

        <div className="space-y-2 border-t border-[var(--hira-border)] p-3">
          <Link
            href="/dashboard"
            onClick={onSelect}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 text-xs font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Workspace app
          </Link>

          <div className="grid grid-cols-2 gap-1.5">
            <ThemeToggle
              variant="compact"
              className="w-full justify-center px-2"
            />
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-2 text-xs font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />

      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[252px] lg:flex-col lg:border-r lg:border-[var(--hira-border)] lg:bg-[var(--hira-surface)]">
        {renderSidebar()}
      </aside>

      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 lg:hidden">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Open internal navigation"
            onClick={() => setMobileOpen(true)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)]"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <HiraLogo size={20} />
          <RoleBadge role={identity.role} />
        </div>

        <Link
          href="/dashboard"
          className="text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
        >
          Workspace
        </Link>
      </header>

      {mobileOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Internal navigation"
          className="fixed inset-0 z-50 flex lg:hidden"
        >
          <div
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-[var(--hira-backdrop)]"
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-dvh w-[min(280px,84dvw)] flex-col border-r border-[var(--hira-border)] bg-[var(--hira-surface)]">
            <div className="flex justify-end px-3 pt-3">
              <button
                type="button"
                aria-label="Close internal navigation"
                onClick={() => setMobileOpen(false)}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--hira-radius-control)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              {renderSidebar(() => setMobileOpen(false))}
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex min-h-dvh flex-col lg:pl-[252px]">
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--hira-border)] pb-5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Shield
                  className="h-4 w-4 text-[var(--hira-accent-text)]"
                  aria-hidden="true"
                />
                <span className="font-mono text-[11px] font-semibold tracking-wider text-[var(--hira-ink-muted)] uppercase">
                  Hira Internal Monitoring
                </span>
                <RoleBadge role={identity.role} />
              </div>
              <h1 className="font-display mt-1.5 text-2xl font-bold text-[var(--hira-ink)]">
                {currentMeta.heading}
              </h1>
              <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
                {currentMeta.subtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isMetricsTab(activeTab) ? (
                <div
                  role="group"
                  aria-label="Timeframe"
                  className="inline-flex rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-1"
                >
                  {INTERNAL_TIME_RANGES.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={range === opt}
                      onClick={() => setRange(opt)}
                      className={cn(
                        "min-h-9 rounded-[6px] px-2.5 text-xs font-medium uppercase transition-colors",
                        range === opt
                          ? "bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                          : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                      )}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              ) : null}

              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadActivePanel()}
                disabled={panelLoading}
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", panelLoading && "animate-spin")}
                  aria-hidden="true"
                />
                Refresh
              </Button>

              {isMetricsTab(activeTab) ? (
                <Button
                  variant="emerald"
                  size="sm"
                  onClick={() => void handleExportCsv()}
                  disabled={exporting || panelLoading}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {exporting ? "Exporting..." : "Export CSV"}
                </Button>
              ) : null}
            </div>
          </header>

          {panelError ? (
            <div className="mt-5 flex items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-4 py-3 text-xs text-[var(--hira-status-error-fg)]">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{panelError}</span>
            </div>
          ) : null}

          <div className="mt-6 flex-1">
            {panelLoading &&
            ((isMetricsTab(activeTab) && metricsData?.domain !== activeTab) ||
              (activeTab === "roles" && !rolesData) ||
              (activeTab === "audit" && !auditData)) ? (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <Skeleton className="h-28 w-full" />
                  <Skeleton className="h-28 w-full" />
                  <Skeleton className="h-28 w-full" />
                  <Skeleton className="h-28 w-full" />
                </div>
                <Skeleton className="h-64 w-full" />
              </div>
            ) : null}

            {activeTab === "overview" &&
            metricsData?.domain === "overview" ? (
              <OverviewPanel
                data={metricsData as OverviewMetricsPayload}
                onNavigateTab={(tab) => {
                  if (identity.allowedTabs.includes(tab)) setActiveTab(tab);
                }}
              />
            ) : null}

            {activeTab === "operations" &&
            metricsData?.domain === "operations" ? (
              <OperationsPanel
                data={metricsData as OperationsMetricsPayload}
                canModerate={canModerate}
                search={opsSearch}
                statusFilter={opsStatus}
                originFilter={opsOrigin}
                onFilterChange={(next) => {
                  if (next.search !== undefined) setOpsSearch(next.search);
                  if (next.statusFilter !== undefined) {
                    setOpsStatus(next.statusFilter);
                  }
                  if (next.originFilter !== undefined) {
                    setOpsOrigin(next.originFilter);
                  }
                }}
                onModerateOpportunity={handleModerateOpportunity}
              />
            ) : null}

            {activeTab === "business" &&
            metricsData?.domain === "business" ? (
              <BusinessPanel data={metricsData as BusinessMetricsPayload} />
            ) : null}

            {activeTab === "growth" && metricsData?.domain === "growth" ? (
              <GrowthPanel data={metricsData as GrowthMetricsPayload} />
            ) : null}

            {activeTab === "marketing" &&
            metricsData?.domain === "marketing" ? (
              <MarketingPanel data={metricsData as MarketingMetricsPayload} />
            ) : null}

            {activeTab === "roles" && rolesData ? (
              <RolesPanel
                data={rolesData}
                currentUserRole={identity.role}
                onAssignRole={handleAssignRole}
                onUpdateMember={handleUpdateMember}
              />
            ) : null}

            {activeTab === "audit" && auditData ? (
              <AuditPanel
                logs={auditData}
                actionFilter={auditAction}
                roleFilter={auditRole}
                onFilterChange={(next) => {
                  if (next.actionFilter !== undefined) {
                    setAuditAction(next.actionFilter);
                  }
                  if (next.roleFilter !== undefined) {
                    setAuditRole(next.roleFilter);
                  }
                }}
              />
            ) : null}
          </div>
        </main>
      </div>
    </div>
  );
}

export function InternalConsole() {
  const walletAuthStatus = useWalletAuthStatus();

  if (walletAuthStatus === "loading") {
    return (
      <div className="min-h-dvh bg-[var(--hira-canvas)] p-6">
        <div className="mx-auto max-w-6xl space-y-6">
          <Skeleton className="h-10 w-56" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  if (walletAuthStatus === "unconfigured") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--hira-canvas)] px-4">
        <main className="hira-card max-w-md rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 text-sm text-[var(--hira-ink-secondary)]">
          <h1 className="font-display text-lg font-bold text-[var(--hira-ink)]">
            Internal console unavailable
          </h1>
          <p className="mt-2">
            Privy authentication credentials must be configured before accessing
            the internal monitoring console.
          </p>
        </main>
      </div>
    );
  }

  return <InternalConsoleInner />;
}

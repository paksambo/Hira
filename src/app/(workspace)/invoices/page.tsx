"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Copy,
  FileText,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { TokenIcon } from "@/components/ui/token-icon";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { getChainConfig } from "@/config/chains";
import type {
  InvoiceMode,
  InvoiceStatus,
  MilestoneStatus,
  PaymentType,
} from "@/db/schema";
import { useSearchShortcut } from "@/hooks/use-search-shortcut";
import { formatTokenAmount } from "@/lib/money";
import { getInvoiceStatusMeta } from "@/lib/status";
import { cn } from "@/lib/utils";

interface InvoiceMilestoneItem {
  id: string;
  sequenceOrder: number;
  title: string;
  amountUnits: string;
  status: MilestoneStatus;
}

interface InvoiceListItem {
  id: string;
  slug: string;
  mode: InvoiceMode;
  paymentType: PaymentType;
  title: string;
  recipientAddress: string;
  targetChainId: number;
  targetTokenSymbol: string;
  targetTokenDecimals: number;
  totalAmountUnits: string;
  status: InvoiceStatus;
  expiresAt: string;
  createdAt: string;
  milestones?: InvoiceMilestoneItem[];
}

type InvoiceTab = "created" | "payables";

const INVOICE_TABS: readonly InvoiceTab[] = ["created", "payables"];
const INVOICE_DRAFT_STORAGE_KEY = "hira:invoice-draft:v1";

function InvoicesInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const { activeMode, getAccessToken } = useWorkspace();

  const [tab, setTab] = useState<InvoiceTab>(() => {
    if (tabParam === "payables") return "payables";
    if (tabParam === "created") return "created";
    return activeMode === "COMPANY" ? "payables" : "created";
  });

  useEffect(() => {
    if (tabParam === "payables" || tabParam === "created") {
      setTab(tabParam);
    } else {
      setTab(activeMode === "COMPANY" ? "payables" : "created");
    }
  }, [tabParam, activeMode]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchInputRef);

  function handleDuplicateInvoice(inv: InvoiceListItem) {
    try {
      const decimals = inv.targetTokenDecimals;
      const draft = {
        duplicatedFrom: inv.title,
        paymentType: inv.paymentType,
        title: `${inv.title} (Copy)`.slice(0, 120),
        description: "",
        recipientAddress: inv.recipientAddress,
        targetChainId: inv.targetChainId,
        targetTokenSymbol: inv.targetTokenSymbol,
        expiryDays: 7,
        fullAmount:
          inv.paymentType === "FULL"
            ? formatTokenAmount(inv.totalAmountUnits, decimals, decimals)
            : "",
        fullHandoverUrl: "",
        fullHandoverNote: "",
        milestones:
          inv.paymentType === "MILESTONE" && inv.milestones && inv.milestones.length >= 2
            ? inv.milestones.slice(0, 5).map((m, idx) => ({
                id: `dup-${Date.now()}-${idx}`,
                title: m.title,
                amount: formatTokenAmount(m.amountUnits, decimals, decimals),
                handoverUrl: "",
                handoverNote: "",
              }))
            : undefined,
      };
      window.sessionStorage.setItem(
        INVOICE_DRAFT_STORAGE_KEY,
        JSON.stringify(draft)
      );
    } catch {
      // Ignore storage failures and continue to /invoices/new.
    }
    router.push("/invoices/new?duplicated=1");
  }

  const [created, setCreated] = useState<InvoiceListItem[]>([]);
  const [payables, setPayables] = useState<InvoiceListItem[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<InvoiceListItem | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const tabRefs = useRef<Record<InvoiceTab, HTMLButtonElement | null>>({
    created: null,
    payables: null,
  });

  function handleTabKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % INVOICE_TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + INVOICE_TABS.length) % INVOICE_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = INVOICE_TABS.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const targetTab = INVOICE_TABS[nextIndex]!;
      setTab(targetTab);
      tabRefs.current[targetTab]?.focus();
    }
  }

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError("Session expired. Please sign in again.");
        return;
      }

      const res = await fetch("/api/invoices", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });

      const data = (await res.json()) as {
        created?: InvoiceListItem[];
        payables?: InvoiceListItem[];
        error?: string;
      };

      if (!res.ok) {
        setError(data.error ?? "Unable to load invoices.");
        return;
      }

      setCreated(data.created ?? []);
      setPayables(data.payables ?? []);
    } catch {
      setError("Network error while loading invoices.");
    } finally {
      setLoading(false);
    }
  }, [getAccessToken]);

  useEffect(() => {
    void fetchInvoices();
  }, [fetchInvoices]);

  function closeCancelDialog() {
    if (cancelling) return;
    setCancelTarget(null);
    setCancelError(null);
  }

  async function handleConfirmCancelInvoice() {
    if (!cancelTarget) return;
    setCancelError(null);
    setCancelling(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setCancelError("Session expired. Please sign in again.");
        return;
      }

      const res = await fetch(
        `/api/invoices/${encodeURIComponent(cancelTarget.slug)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: "CANCEL" }),
        }
      );

      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setCancelError(data.error ?? "Unable to cancel invoice.");
        return;
      }

      const cancelledTitle = cancelTarget.title;
      const cancelledId = cancelTarget.id;
      setCreated((prev) =>
        prev.map((item) =>
          item.id === cancelledId ? { ...item, status: "CANCELLED" } : item
        )
      );
      setStatusNotice(
        `Invoice "${cancelledTitle}" has been cancelled and its payment link is now disabled.`
      );
      setCancelTarget(null);
    } catch {
      setCancelError("Network error while cancelling invoice.");
    } finally {
      setCancelling(false);
    }
  }

  const activeList = tab === "created" ? created : payables;

  const filteredList = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return activeList;
    return activeList.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.targetTokenSymbol.toLowerCase().includes(q)
    );
  }, [activeList, query]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--hira-ink)] sm:text-3xl">
            Invoices
          </h1>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            Create payment links, track sequential milestones, and settle open payables.
          </p>
        </div>

        <Link
          href="/invoices/new"
          className="inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New invoice
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Invoice lists"
          className="inline-flex border-b border-[var(--hira-border)]"
        >
          <button
            ref={(el) => {
              tabRefs.current.created = el;
            }}
            type="button"
            role="tab"
            id="tab-created"
            aria-selected={tab === "created"}
            aria-controls="panel-invoices"
            tabIndex={tab === "created" ? 0 : -1}
            onClick={() => setTab("created")}
            onKeyDown={(e) => handleTabKeyDown(e, 0)}
            className={cn(
              "min-h-11 border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              tab === "created"
                ? "border-[var(--hira-ink)] text-[var(--hira-ink)] font-semibold"
                : "border-transparent text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
            )}
          >
            Created by me ({created.length})
          </button>
          <button
            ref={(el) => {
              tabRefs.current.payables = el;
            }}
            type="button"
            role="tab"
            id="tab-payables"
            aria-selected={tab === "payables"}
            aria-controls="panel-invoices"
            tabIndex={tab === "payables" ? 0 : -1}
            onClick={() => setTab("payables")}
            onKeyDown={(e) => handleTabKeyDown(e, 1)}
            className={cn(
              "min-h-11 border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              tab === "payables"
                ? "border-[var(--hira-ink)] text-[var(--hira-ink)] font-semibold"
                : "border-transparent text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
            )}
          >
            Payables ({payables.length})
          </button>
        </div>

        <search className="w-full sm:w-72">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--hira-ink-muted)]"
              aria-hidden="true"
            />
            <Input
              ref={searchInputRef}
              type="search"
              aria-label="Filter invoices"
              placeholder="Search title or asset (/)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-h-11 pl-9 text-base md:text-sm"
            />
          </div>
        </search>
      </div>

      {statusNotice ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-4 py-3 text-sm text-[var(--hira-status-paid-fg)]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {statusNotice}
          </span>
          <button
            type="button"
            aria-label="Dismiss status message"
            onClick={() => setStatusNotice(null)}
            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-[var(--hira-radius-control)] hover:bg-[var(--hira-subtle)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-4 py-3 text-sm text-[var(--hira-status-error-fg)]"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {error}
          </span>
          <Button variant="outline" size="sm" onClick={() => void fetchInvoices()}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : null}

      <div
        role="tabpanel"
        id="panel-invoices"
        aria-labelledby={tab === "created" ? "tab-created" : "tab-payables"}
      >
      {loading ? (
        <div className="space-y-3">
          <div className="h-24 animate-pulse rounded-[var(--hira-radius-card)] bg-[var(--hira-subtle)]" />
          <div className="h-24 animate-pulse rounded-[var(--hira-radius-card)] bg-[var(--hira-subtle)]" />
        </div>
      ) : filteredList.length === 0 ? (
        <div className="rounded-[var(--hira-radius-card)] border border-dashed border-[var(--hira-border)] bg-[var(--hira-surface)] p-10 text-center">
          <FileText
            className="mx-auto h-8 w-8 text-[var(--hira-ink-muted)]"
            aria-hidden="true"
          />
          <h2 className="mt-3 font-display text-base font-semibold text-[var(--hira-ink)]">
            {query.trim()
              ? "No matching invoices"
              : tab === "created"
                ? "No invoices created yet"
                : "No payables found"}
          </h2>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            {query.trim()
              ? "Try another title, asset ticker, or clear the search."
              : tab === "created"
                ? "Create a full or sequential milestone payment link with optional encrypted deliverable handover."
                : "Invoices assigned to your account to pay appear here."}
          </p>
          {!query.trim() && tab === "created" ? (
            <Link
              href="/invoices/new"
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New invoice
            </Link>
          ) : null}
        </div>
      ) : (
        <ul className="space-y-3">
          {filteredList.map((inv) => {
            const chain = getChainConfig(inv.targetChainId);
            const badge = getInvoiceStatusMeta(inv.status);
            const totalSteps = inv.milestones?.length ?? 1;
            const settledSteps =
              inv.milestones?.filter((m) => m.status === "COMPLETED").length ?? 0;
            const hasProcessingStep =
              inv.milestones?.some((m) => m.status === "PROCESSING") ?? false;
            const isExpiredUnpaid =
              inv.status === "AWAITING_PAYMENT" &&
              new Date(inv.expiresAt).getTime() <= Date.now();
            const canCancel =
              tab === "created" &&
              inv.status === "AWAITING_PAYMENT" &&
              !isExpiredUnpaid &&
              settledSteps === 0 &&
              !hasProcessingStep;

            return (
              <li
                key={inv.id}
                className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={badge.tone}>
                        {badge.label}
                      </StatusBadge>
                      <span className="inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2.5 py-0.5 text-xs text-[var(--hira-ink-secondary)]">
                        {inv.paymentType === "MILESTONE" ? (
                          <>
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            {settledSteps}/{totalSteps} milestones
                          </>
                        ) : inv.mode === "DIRECT_SEND" ? (
                          "Direct send"
                        ) : (
                          "Full payment"
                        )}
                      </span>
                    </div>

                    <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                      {inv.title}
                    </h2>

                    <p className="text-xs text-[var(--hira-ink-muted)]">
                      Settles on {chain?.name ?? `Chain ${inv.targetChainId}`} · Link{" "}
                      <code className="font-mono text-[var(--hira-ink-secondary)]">
                        /pay/{inv.slug}
                      </code>
                    </p>
                  </div>

                  <div className="flex w-full flex-wrap items-center justify-between gap-3 border-t border-[var(--hira-border)] pt-3 sm:w-auto sm:flex-nowrap sm:justify-end sm:border-t-0 sm:pt-0">
                    <div className="text-left sm:text-right">
                      <span className="tabular-money inline-flex items-center gap-1.5 text-lg font-semibold text-[var(--hira-ink)]">
                        <TokenIcon symbol={inv.targetTokenSymbol} size={18} />
                        {formatTokenAmount(
                          inv.totalAmountUnits,
                          inv.targetTokenDecimals,
                          inv.targetTokenSymbol === "IDRX" ? 0 : 2
                        )}{" "}
                        {inv.targetTokenSymbol}
                      </span>
                      <span className="block text-xs text-[var(--hira-ink-muted)]">
                        Expires {new Date(inv.expiresAt).toLocaleDateString()}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {tab === "created" && inv.mode !== "DIRECT_SEND" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDuplicateInvoice(inv)}
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          Duplicate
                        </Button>
                      ) : null}

                      {canCancel ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setCancelError(null);
                            setCancelTarget(inv);
                          }}
                          className="text-[var(--hira-danger-text)] hover:border-[var(--hira-status-error-border)] hover:bg-[var(--hira-status-error-bg)]"
                        >
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          Cancel
                        </Button>
                      ) : null}

                      <CopyButton
                        variant="outline"
                        size="sm"
                        getValue={() => `${window.location.origin}/pay/${inv.slug}`}
                        label="Copy link"
                        copiedLabel="Copied"
                        copiedAnnouncement={`Payment link for ${inv.title} copied to clipboard.`}
                      />

                      <Link
                        href={`/pay/${inv.slug}`}
                        className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
                      >
                        {tab === "payables" &&
                        (inv.status === "AWAITING_PAYMENT" ||
                          inv.status === "IN_PROGRESS")
                          ? "Pay invoice"
                          : "View invoice"}
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      </div>

      <Dialog
        open={cancelTarget !== null}
        onClose={closeCancelDialog}
        closedBy={cancelling ? "none" : "any"}
        ariaLabelledBy="cancel-invoice-title"
        className="w-[min(94vw,460px)] p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="cancel-invoice-title"
              className="font-display text-lg font-bold text-[var(--hira-ink)]"
            >
              Cancel unpaid invoice?
            </h2>
            <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
              Cancelling{" "}
              <span className="font-semibold text-[var(--hira-ink)]">
                {cancelTarget?.title}
              </span>{" "}
              immediately disables{" "}
              <code className="font-mono">/pay/{cancelTarget?.slug}</code> so no payment can be submitted against it. This cannot be undone.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close cancel confirmation"
            onClick={closeCancelDialog}
            disabled={cancelling}
            className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {cancelError ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{cancelError}</span>
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--hira-border)] pt-4">
          <Button
            variant="outline"
            autoFocus
            onClick={closeCancelDialog}
            disabled={cancelling}
          >
            Keep invoice
          </Button>
          <Button
            variant="destructive"
            disabled={cancelling}
            onClick={() => void handleConfirmCancelInvoice()}
          >
            {cancelling ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Cancelling...
              </>
            ) : (
              "Cancel invoice"
            )}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

export default function InvoicesPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-[var(--hira-radius-control)] bg-[var(--hira-subtle)]" />
          <div className="h-32 animate-pulse rounded-[var(--hira-radius-card)] bg-[var(--hira-subtle)]" />
        </div>
      }
    >
      <InvoicesInner />
    </Suspense>
  );
}

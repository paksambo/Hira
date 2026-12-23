"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Copy,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { getChainConfig } from "@/config/chains";
import type {
  InvoiceMode,
  InvoiceStatus,
  MilestoneStatus,
  PaymentType,
} from "@/db/schema";
import { formatTokenAmount } from "@/lib/money";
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

function statusMeta(status: InvoiceStatus): { label: string; className: string } {
  switch (status) {
    case "COMPLETED":
      return {
        label: "Completed",
        className:
          "border-[var(--hira-accent-border)] bg-[var(--hira-status-paid-bg)] text-[var(--hira-status-paid-fg)]",
      };
    case "IN_PROGRESS":
      return {
        label: "In Progress",
        className:
          "border-[#FDE68A] bg-[var(--hira-status-pending-bg)] text-[var(--hira-status-pending-fg)]",
      };
    case "AWAITING_PAYMENT":
      return {
        label: "Awaiting Payment",
        className:
          "border-[#FDE68A] bg-[var(--hira-status-pending-bg)] text-[var(--hira-status-pending-fg)]",
      };
    case "EXPIRED":
      return {
        label: "Expired",
        className:
          "border-[#FECACA] bg-[var(--hira-status-error-bg)] text-[var(--hira-status-error-fg)]",
      };
    case "CANCELLED":
      return {
        label: "Cancelled",
        className:
          "border-[#FECACA] bg-[var(--hira-status-error-bg)] text-[var(--hira-status-error-fg)]",
      };
    case "DRAFT":
      return {
        label: "Draft",
        className:
          "border-[var(--hira-border)] bg-[var(--hira-status-locked-bg)] text-[var(--hira-status-locked-fg)]",
      };
  }
}

function InvoicesInner() {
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
    }
  }, [tabParam]);

  const [created, setCreated] = useState<InvoiceListItem[]>([]);
  const [payables, setPayables] = useState<InvoiceListItem[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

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

  async function handleCopyLink(slug: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/pay/${slug}`);
      setCopiedSlug(slug);
      setTimeout(() => {
        setCopiedSlug((prev) => (prev === slug ? null : prev));
      }, 1800);
    } catch {
      // Clipboard unavailable.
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
          New Invoice
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Invoice lists"
          className="inline-flex rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-subtle)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "created"}
            onClick={() => setTab("created")}
            className={cn(
              "min-h-9 rounded-[6px] px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer",
              tab === "created"
                ? "bg-[var(--hira-surface)] text-[var(--hira-ink)] shadow-xs"
                : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
            )}
          >
            Created by Me ({created.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "payables"}
            onClick={() => setTab("payables")}
            className={cn(
              "min-h-9 rounded-[6px] px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer",
              tab === "payables"
                ? "bg-[var(--hira-surface)] text-[var(--hira-ink)] shadow-xs"
                : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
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
              type="search"
              aria-label="Filter invoices"
              placeholder="Search title or asset..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-h-11 pl-9 text-sm"
            />
          </div>
        </search>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[#FECACA] bg-[var(--hira-status-error-bg)] px-4 py-3 text-sm text-[var(--hira-status-error-fg)]"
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
                ? "Build a single or sequential milestone payment link in under a minute."
                : "Invoices you pay or receive as a company appear here."}
          </p>
          {!query.trim() && tab === "created" ? (
            <Link
              href="/invoices/new"
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Invoice
            </Link>
          ) : null}
        </div>
      ) : (
        <ul className="space-y-3">
          {filteredList.map((inv) => {
            const chain = getChainConfig(inv.targetChainId);
            const badge = statusMeta(inv.status);
            const totalSteps = inv.milestones?.length ?? 1;
            const settledSteps =
              inv.milestones?.filter((m) => m.status === "COMPLETED").length ?? 0;

            return (
              <li
                key={inv.id}
                className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-[var(--hira-radius-pill)] border px-2.5 py-0.5 text-xs font-medium",
                          badge.className
                        )}
                      >
                        {badge.label}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-2.5 py-0.5 text-xs text-[var(--hira-ink-secondary)]">
                        {inv.paymentType === "MILESTONE" ? (
                          <>
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            {settledSteps}/{totalSteps} Milestones
                          </>
                        ) : inv.mode === "DIRECT_SEND" ? (
                          "Direct Send"
                        ) : (
                          "Full Payment"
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

                  <div className="flex flex-col items-end gap-3 sm:flex-row sm:items-center">
                    <div className="text-right">
                      <span className="tabular-money block text-lg font-semibold text-[var(--hira-ink)]">
                        {formatTokenAmount(
                          inv.totalAmountUnits,
                          inv.targetTokenDecimals,
                          2
                        )}{" "}
                        {inv.targetTokenSymbol}
                      </span>
                      <span className="block text-xs text-[var(--hira-ink-muted)]">
                        Expires {new Date(inv.expiresAt).toLocaleDateString()}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCopyLink(inv.slug)}
                      >
                        {copiedSlug === inv.slug ? (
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
                            Copy Link
                          </>
                        )}
                      </Button>

                      <Link
                        href={`/pay/${inv.slug}`}
                        className="inline-flex min-h-10 items-center gap-1 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3 py-2 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
                      >
                        {tab === "payables" &&
                        (inv.status === "AWAITING_PAYMENT" ||
                          inv.status === "IN_PROGRESS")
                          ? "Pay"
                          : "Open"}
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

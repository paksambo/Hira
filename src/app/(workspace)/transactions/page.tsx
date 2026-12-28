"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TokenIcon } from "@/components/ui/token-icon";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { getChainConfig } from "@/config/chains";
import type { InvoiceMode, MilestoneStatus, PaymentAttemptStatus, PaymentType } from "@/db/schema";
import { useSearchShortcut } from "@/hooks/use-search-shortcut";
import { formatCurrencyDisplay } from "@/lib/money";
import { formatRouteFeeText, getAttemptStatusMeta } from "@/lib/status";
import { cn } from "@/lib/utils";

interface TransactionRecord {
  id: string;
  direction: "SENT" | "RECEIVED";
  status: PaymentAttemptStatus;
  senderAddress: string;
  sourceChainId: number;
  sourceTokenAddress: string;
  sourceTokenSymbol: string;
  sourceTokenDecimals: number;
  sourceAmountUnits: string;
  minAmountOutUnits: string;
  platformFeeBps: number;
  lifiTool: string | null;
  sourceTxHash: string;
  destTxHash: string | null;
  sourceExplorerUrl: string | null;
  destExplorerUrl: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
  milestone: {
    id: string;
    title: string;
    sequenceOrder: number;
    amountUnits: string;
    status: MilestoneStatus;
    unlockedAt: string | null;
  };
  invoice: {
    id: string;
    slug: string;
    title: string;
    mode: InvoiceMode;
    paymentType: PaymentType;
    recipientAddress: string;
    targetChainId: number;
    targetTokenAddress: string;
    targetTokenSymbol: string;
    targetTokenDecimals: number;
  };
}

function shortenHash(hash: string): string {
  if (hash.length < 14) return hash;
  return `${hash.slice(0, 8)}...${hash.slice(-6)}`;
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildTransactionsCsv(rows: TransactionRecord[]): string {
  const header = [
    "Date (UTC)",
    "Direction",
    "Status",
    "Invoice Title",
    "Invoice Slug",
    "Milestone",
    "Paid Amount",
    "Paid Token",
    "Source Network",
    "Settled Amount",
    "Settled Token",
    "Destination Network",
    "Hira Fee (bps)",
    "Route",
    "Sender Address",
    "Recipient Address",
    "Source Tx Hash",
    "Destination Tx Hash",
  ];
  const lines = [header.map(escapeCsvCell).join(",")];
  for (const tx of rows) {
    const sourceChain = getChainConfig(tx.sourceChainId)?.shortName ?? String(tx.sourceChainId);
    const targetChain =
      getChainConfig(tx.invoice.targetChainId)?.shortName ??
      String(tx.invoice.targetChainId);
    const paidAmount = formatCurrencyDisplay(
      tx.sourceAmountUnits,
      tx.sourceTokenDecimals,
      tx.sourceTokenSymbol,
      6
    );
    const settledAmount = formatCurrencyDisplay(
      tx.milestone.amountUnits,
      tx.invoice.targetTokenDecimals,
      tx.invoice.targetTokenSymbol,
      6
    );
    lines.push(
      [
        tx.createdAt,
        tx.direction,
        tx.status,
        tx.invoice.title,
        tx.invoice.slug,
        tx.milestone.title,
        paidAmount,
        tx.sourceTokenSymbol,
        sourceChain,
        settledAmount,
        tx.invoice.targetTokenSymbol,
        targetChain,
        String(tx.platformFeeBps),
        tx.lifiTool ?? "Direct",
        tx.senderAddress,
        tx.invoice.recipientAddress,
        tx.sourceTxHash,
        tx.destTxHash ?? "",
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

function AttemptBadge({ status }: { status: PaymentAttemptStatus }) {
  const meta = getAttemptStatusMeta(status);
  return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>;
}

export default function TransactionsPage() {
  const { activeMode, getAccessToken } = useWorkspace();

  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [directionFilter, setDirectionFilter] = useState<
    "ALL" | "SENT" | "RECEIVED"
  >("ALL");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "COMPLETED" | "ACTIVE" | "FAILED"
  >("ALL");
  const [query, setQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchInputRef);

  function handleExportCsv() {
    if (filtered.length === 0) return;
    const csv = buildTransactionsCsv(filtered);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hira-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const loadTransactions = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError("Your session expired. Sign in again to continue.");
        return;
      }

      const res = await fetch("/api/transactions", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = (await res.json()) as {
        transactions?: TransactionRecord[];
        error?: string;
      };
      if (!res.ok || !data.transactions) {
        setError(data.error ?? "Unable to load transactions.");
        return;
      }
      setTransactions(data.transactions);
    } catch {
      setError("Network error while loading transaction history.");
    } finally {
      setLoading(false);
    }
  }, [getAccessToken]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (directionFilter !== "ALL" && tx.direction !== directionFilter) {
        return false;
      }
      if (statusFilter === "COMPLETED" && tx.status !== "COMPLETED") {
        return false;
      }
      if (
        statusFilter === "ACTIVE" &&
        tx.status !== "SUBMITTED" &&
        tx.status !== "BRIDGING"
      ) {
        return false;
      }
      if (
        statusFilter === "FAILED" &&
        tx.status !== "FAILED" &&
        tx.status !== "REFUNDED"
      ) {
        return false;
      }
      if (!q) return true;
      return (
        tx.invoice.title.toLowerCase().includes(q) ||
        tx.invoice.slug.toLowerCase().includes(q) ||
        tx.milestone.title.toLowerCase().includes(q) ||
        tx.sourceTxHash.toLowerCase().includes(q) ||
        tx.senderAddress.toLowerCase().includes(q) ||
        tx.invoice.recipientAddress.toLowerCase().includes(q)
      );
    });
  }, [transactions, directionFilter, statusFilter, query]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1
            id="tx-table-title"
            className="font-display text-2xl font-bold text-[var(--hira-ink)]"
          >
            Transactions &amp; receipts
          </h1>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            {activeMode === "COMPANY"
              ? "Audit trail for outgoing payouts, network routing hashes, and downloadable PDF receipts."
              : "Audit trail for settled invoices, incoming payouts, and downloadable PDF receipts."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={loading || filtered.length === 0}
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            Export CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadTransactions()}
            disabled={loading}
          >
            <RefreshCw
              className={cn("h-4 w-4", loading && "animate-spin")}
              aria-hidden="true"
            />
            Refresh
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter by direction"
            className="flex flex-wrap items-center gap-2"
          >
            {(["ALL", "SENT", "RECEIVED"] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                aria-pressed={directionFilter === dir}
                onClick={() => setDirectionFilter(dir)}
                className={cn(
                  "min-h-11 rounded-[var(--hira-radius-pill)] px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  directionFilter === dir
                    ? "bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                    : "bg-[var(--hira-subtle)] text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                )}
              >
                {dir === "ALL" ? "All" : dir === "SENT" ? "Sent" : "Received"}
              </button>
            ))}
          </div>

          <span
            className="mx-1 hidden h-4 w-px bg-[var(--hira-border)] sm:inline-block"
            aria-hidden="true"
          />

          <div
            role="group"
            aria-label="Filter by status"
            className="flex flex-wrap items-center gap-2"
          >
            {(["ALL", "COMPLETED", "ACTIVE", "FAILED"] as const).map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={statusFilter === st}
                onClick={() => setStatusFilter(st)}
                className={cn(
                  "min-h-11 rounded-[var(--hira-radius-pill)] px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  statusFilter === st
                    ? "border border-[var(--hira-ink)] bg-[var(--hira-surface)] text-[var(--hira-ink)]"
                    : "text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)]"
                )}
              >
                {st === "ALL"
                  ? "Any status"
                  : st === "ACTIVE"
                    ? "In progress"
                    : st.charAt(0) + st.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full lg:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--hira-ink-muted)]"
            aria-hidden="true"
          />
          <Input
            ref={searchInputRef}
            type="search"
            aria-label="Search transactions"
            placeholder="Search reference or tx hash (/)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-h-11 pl-9 text-base md:text-sm"
          />
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[var(--hira-radius-card)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-4 text-sm text-[var(--hira-status-error-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-8 text-sm text-[var(--hira-ink-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Loading settlement history...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-10 text-center">
          <p className="font-display text-base font-semibold text-[var(--hira-ink)]">
            No matching transactions
          </p>
          <p className="mt-1 text-sm text-[var(--hira-ink-secondary)]">
            {transactions.length === 0
              ? "Completed invoices and direct transfers will appear here with downloadable PDF receipts."
              : "Adjust your filters or search query to view other records."}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            {transactions.length > 0 ? (
              <Button
                variant="outline"
                onClick={() => {
                  setDirectionFilter("ALL");
                  setStatusFilter("ALL");
                  setQuery("");
                }}
              >
                Clear filters
              </Button>
            ) : null}
            <Link
              href={activeMode === "COMPANY" ? "/send" : "/invoices/new"}
              className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
            >
              {activeMode === "COMPANY" ? "Wallet & Send" : "New invoice"}
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile semantic card list (preserves native table semantics on desktop without display:block overrides) */}
          <ul
            aria-label="Transaction settlement history"
            className="divide-y divide-[var(--hira-border)] rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] md:hidden"
          >
            {filtered.map((tx) => {
              const sourceChain = getChainConfig(tx.sourceChainId);
              const targetChain = getChainConfig(tx.invoice.targetChainId);
              const targetFormatted = formatCurrencyDisplay(
                tx.milestone.amountUnits,
                tx.invoice.targetTokenDecimals,
                tx.invoice.targetTokenSymbol,
                6
              );
              const sourceFormatted = formatCurrencyDisplay(
                tx.sourceAmountUnits,
                tx.sourceTokenDecimals,
                tx.sourceTokenSymbol,
                6
              );

              return (
                <li key={tx.id}>
                  <article className="space-y-3 p-4">
                    <div className="flex items-start gap-2.5">
                      <span
                        className={cn(
                          "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border",
                          tx.direction === "RECEIVED"
                            ? "border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] text-[var(--hira-status-paid-fg)]"
                            : "border-[var(--hira-border)] bg-[var(--hira-subtle)] text-[var(--hira-ink)]"
                        )}
                      >
                        {tx.direction === "RECEIVED" ? (
                          <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/pay/${tx.invoice.slug}`}
                          className="block truncate text-sm font-medium text-[var(--hira-ink)] hover:underline"
                        >
                          {tx.invoice.title}
                        </Link>
                        <p className="text-xs text-[var(--hira-ink-secondary)]">
                          {tx.direction === "RECEIVED" ? "Received" : "Sent"} ·{" "}
                          {tx.milestone.title}
                        </p>
                        <p className="tabular-money text-xs text-[var(--hira-ink-muted)]">
                          {new Date(tx.createdAt).toLocaleDateString("en-US", {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}
                        </p>
                      </div>
                    </div>

                    <dl className="space-y-1.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <dt className="font-medium text-[var(--hira-ink-muted)]">
                          Amount
                        </dt>
                        <dd className="text-right">
                          <span className="tabular-money inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--hira-ink)]">
                            <TokenIcon
                              symbol={tx.invoice.targetTokenSymbol}
                              size={16}
                            />
                            {targetFormatted} {tx.invoice.targetTokenSymbol}
                          </span>
                          <span className="tabular-money mt-0.5 flex items-center justify-end gap-1 text-xs text-[var(--hira-ink-muted)]">
                            <span>Paid</span>
                            <TokenIcon symbol={tx.sourceTokenSymbol} size={13} />
                            <span>
                              {sourceFormatted} {tx.sourceTokenSymbol}
                            </span>
                          </span>
                        </dd>
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <dt className="font-medium text-[var(--hira-ink-muted)]">
                          Route
                        </dt>
                        <dd className="text-right">
                          <span className="text-[var(--hira-ink)]">
                            {sourceChain?.shortName ?? tx.sourceChainId} to{" "}
                            {targetChain?.shortName ?? tx.invoice.targetChainId}
                          </span>
                          <span className="block text-[var(--hira-ink-muted)]">
                            {formatRouteFeeText(tx.platformFeeBps, tx.lifiTool)}
                          </span>
                        </dd>
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <dt className="font-medium text-[var(--hira-ink-muted)]">
                          Status
                        </dt>
                        <dd className="text-right">
                          <AttemptBadge status={tx.status} />
                          {(tx.status === "FAILED" || tx.status === "REFUNDED") &&
                          tx.failureReason ? (
                            <p className="mt-1 max-w-[220px] text-xs leading-snug text-[var(--hira-status-error-fg)]">
                              {tx.failureReason}
                            </p>
                          ) : null}
                        </dd>
                      </div>
                    </dl>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {tx.status === "FAILED" || tx.status === "REFUNDED" ? (
                        <Link
                          href={`/pay/${tx.invoice.slug}`}
                          className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3 py-1.5 text-xs font-medium text-[var(--hira-status-error-fg)] hover:opacity-90"
                        >
                          Retry payment
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      ) : null}
                      {tx.sourceExplorerUrl ? (
                        <a
                          href={tx.sourceExplorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tabular-money inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] px-3 py-1.5 text-xs text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
                          title={tx.sourceTxHash}
                        >
                          {shortenHash(tx.sourceTxHash)}
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ) : null}

                      {tx.destExplorerUrl ? (
                        <a
                          href={tx.destExplorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] px-3 py-1.5 text-xs text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
                        >
                          Destination tx
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ) : null}

                      {tx.status === "COMPLETED" ? (
                        <a
                          href={`/api/receipt/${encodeURIComponent(tx.id)}?slug=${encodeURIComponent(tx.invoice.slug)}`}
                          aria-label={`Download PDF receipt for ${tx.invoice.title}`}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--hira-accent-fg)] hover:bg-[var(--hira-accent-hover)]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Receipt PDF
                        </a>
                      ) : null}
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>

          {/* Desktop semantic table */}
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="tx-table-title"
            className="hidden overflow-x-auto rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] md:block"
          >
            <table className="w-full border-collapse text-left text-sm">
              <caption className="visually-hidden">
                Transaction settlement history and PDF receipts
              </caption>
              <thead className="sticky top-0 z-10 border-b border-[var(--hira-border)] bg-[var(--hira-canvas)] text-xs font-semibold uppercase tracking-wide text-[var(--hira-ink-secondary)]">
                <tr>
                  <th scope="col" className="px-4 py-3.5">
                    Reference
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Amount
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Route
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right">
                    Audit &amp; receipt
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hira-border)]">
                {filtered.map((tx) => {
                  const sourceChain = getChainConfig(tx.sourceChainId);
                  const targetChain = getChainConfig(tx.invoice.targetChainId);
                  const targetFormatted = formatCurrencyDisplay(
                    tx.milestone.amountUnits,
                    tx.invoice.targetTokenDecimals,
                    tx.invoice.targetTokenSymbol,
                    6
                  );
                  const sourceFormatted = formatCurrencyDisplay(
                    tx.sourceAmountUnits,
                    tx.sourceTokenDecimals,
                    tx.sourceTokenSymbol,
                    6
                  );

                  return (
                    <tr
                      key={tx.id}
                      className="transition-colors hover:bg-[var(--hira-canvas)]/60"
                    >
                      <th scope="row" className="px-4 py-3.5 font-normal">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={cn(
                              "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border",
                              tx.direction === "RECEIVED"
                                ? "border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] text-[var(--hira-status-paid-fg)]"
                                : "border-[var(--hira-border)] bg-[var(--hira-subtle)] text-[var(--hira-ink)]"
                            )}
                          >
                            {tx.direction === "RECEIVED" ? (
                              <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </span>
                          <div className="min-w-0 max-w-[260px]">
                            <Link
                              href={`/pay/${tx.invoice.slug}`}
                              className="block truncate font-medium text-[var(--hira-ink)] hover:underline"
                            >
                              {tx.invoice.title}
                            </Link>
                            <p className="text-xs text-[var(--hira-ink-secondary)]">
                              {tx.direction === "RECEIVED" ? "Received" : "Sent"} ·{" "}
                              {tx.milestone.title}
                            </p>
                            <p className="tabular-money text-xs text-[var(--hira-ink-muted)]">
                              {new Date(tx.createdAt).toLocaleDateString("en-US", {
                                year: "numeric",
                                month: "short",
                                day: "numeric",
                              })}
                            </p>
                          </div>
                        </div>
                      </th>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <span className="tabular-money inline-flex items-center gap-1.5 font-semibold text-[var(--hira-ink)]">
                          <TokenIcon
                            symbol={tx.invoice.targetTokenSymbol}
                            size={16}
                          />
                          {targetFormatted} {tx.invoice.targetTokenSymbol}
                        </span>
                        <p className="tabular-money mt-0.5 flex items-center gap-1 text-xs text-[var(--hira-ink-muted)]">
                          <span>Paid</span>
                          <TokenIcon symbol={tx.sourceTokenSymbol} size={13} />
                          <span>
                            {sourceFormatted} {tx.sourceTokenSymbol}
                          </span>
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap text-xs text-[var(--hira-ink-secondary)]">
                        <span className="text-[var(--hira-ink)]">
                          {sourceChain?.shortName ?? tx.sourceChainId} to{" "}
                          {targetChain?.shortName ?? tx.invoice.targetChainId}
                        </span>
                        <p className="text-[var(--hira-ink-muted)]">
                          {formatRouteFeeText(tx.platformFeeBps, tx.lifiTool)}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <AttemptBadge status={tx.status} />
                        {(tx.status === "FAILED" || tx.status === "REFUNDED") &&
                        tx.failureReason ? (
                          <p className="mt-1.5 max-w-[240px] text-xs leading-snug text-[var(--hira-status-error-fg)]">
                            {tx.failureReason}
                          </p>
                        ) : null}
                      </td>

                      <td className="px-4 py-3.5 align-top text-right">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {tx.status === "FAILED" || tx.status === "REFUNDED" ? (
                            <Link
                              href={`/pay/${tx.invoice.slug}`}
                              className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3 py-1.5 text-xs font-medium text-[var(--hira-status-error-fg)] hover:opacity-90"
                            >
                              Retry payment
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </Link>
                          ) : null}
                          {tx.sourceExplorerUrl ? (
                            <a
                              href={tx.sourceExplorerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="tabular-money inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] px-3 py-1.5 text-xs text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
                              title={tx.sourceTxHash}
                            >
                              {shortenHash(tx.sourceTxHash)}
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          ) : null}

                          {tx.destExplorerUrl ? (
                            <a
                              href={tx.destExplorerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-11 items-center gap-1 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] px-3 py-1.5 text-xs text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
                            >
                              Destination tx
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          ) : null}

                          {tx.status === "COMPLETED" ? (
                            <a
                              href={`/api/receipt/${encodeURIComponent(tx.id)}?slug=${encodeURIComponent(tx.invoice.slug)}`}
                              aria-label={`Download PDF receipt for ${tx.invoice.title}`}
                              className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--hira-accent-fg)] hover:bg-[var(--hira-accent-hover)]"
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              Receipt PDF
                            </a>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

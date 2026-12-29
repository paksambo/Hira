import { HiraLogo } from "@/components/ui/hira-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { SkipLink } from "@/components/ui/skip-link";

/**
 * Reusable row skeletons for in-page data loading states inside workspace pages.
 */
export function DashboardInvoiceRowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading active invoices"
      className="divide-y divide-[var(--hira-border)]"
    >
      <span className="visually-hidden">Loading active invoices...</span>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
        >
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-44 max-w-[75%]" rounded="sm" />
            <Skeleton className="h-3 w-32" rounded="sm" />
          </div>
          <div className="flex items-center gap-2.5">
            <Skeleton className="h-4 w-24" rounded="sm" />
            <Skeleton className="h-9 w-22" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DashboardOpportunityRowsSkeleton({
  count = 3,
}: {
  count?: number;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading active opportunities"
      className="divide-y divide-[var(--hira-border)]"
    >
      <span className="visually-hidden">Loading active opportunities...</span>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
        >
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-1.5">
              <Skeleton className="h-5 w-16" rounded="pill" />
              <Skeleton className="h-5 w-24" rounded="pill" />
            </div>
            <Skeleton className="h-4 w-56 max-w-[85%]" rounded="sm" />
            <Skeleton className="h-3 w-36" rounded="sm" />
          </div>
          <div className="flex items-center gap-3">
            <Skeleton className="h-4 w-20" rounded="sm" />
            <Skeleton className="h-11 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading dashboard overview"
      className="space-y-6"
    >
      <span className="visually-hidden">Loading dashboard overview...</span>

      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-56 sm:h-9 sm:w-64" rounded="sm" />
          <Skeleton className="h-4 w-80 max-w-full" rounded="sm" />
        </div>
        <Skeleton className="h-10 w-24" />
      </div>

      {/* Vault wallet bar */}
      <section className="hira-vault rounded-[var(--hira-radius-card)] border p-5 sm:p-6">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-center gap-3.5">
            <Skeleton tone="vault" className="h-11 w-11 shrink-0" />
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton tone="vault" className="h-4 w-24" rounded="sm" />
                <Skeleton tone="vault" className="h-5 w-24" rounded="pill" />
                <Skeleton tone="vault" className="h-5 w-24" rounded="pill" />
              </div>
              <Skeleton tone="vault" className="h-4 w-32" rounded="sm" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:flex xl:items-center">
            <Skeleton tone="vault" className="h-11 w-full xl:w-24" />
            <Skeleton tone="vault" className="h-11 w-full xl:w-24" />
            <Skeleton tone="vault" className="h-11 w-full xl:w-32" />
            <Skeleton tone="vault" className="h-11 w-full xl:w-32" />
          </div>
        </div>
      </section>

      {/* Bento 12-col grid */}
      <div className="grid grid-cols-12 gap-5">
        {/* Earnings summary */}
        <section className="hira-card col-span-12 flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-6">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1.5">
                <Skeleton className="h-5 w-36" rounded="sm" />
                <Skeleton className="h-3.5 w-60 max-w-full" rounded="sm" />
              </div>
              <Skeleton className="h-5 w-16" rounded="sm" />
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] p-4 space-y-2.5">
                <Skeleton tone="accent" className="h-3.5 w-24" rounded="sm" />
                <Skeleton tone="accent" className="h-8 w-32" rounded="sm" />
              </div>
              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 space-y-2.5">
                <Skeleton tone="muted" className="h-3.5 w-24" rounded="sm" />
                <Skeleton tone="muted" className="h-8 w-28" rounded="sm" />
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[var(--hira-border)] pt-4">
            <Skeleton className="h-11 w-28" />
            <Skeleton className="h-11 w-28" />
          </div>
        </section>

        {/* Active invoices & milestones */}
        <section className="hira-card col-span-12 flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-6">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-5 w-48" rounded="sm" />
            <Skeleton className="h-5 w-14" rounded="sm" />
          </div>
          <div className="mt-4">
            <DashboardInvoiceRowsSkeleton count={3} />
          </div>
        </section>

        {/* Active opportunities */}
        <section className="hira-card col-span-12 flex flex-col rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-7">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-5 w-40" rounded="sm" />
            <Skeleton className="h-5 w-32" rounded="sm" />
          </div>
          <div className="mt-4">
            <DashboardOpportunityRowsSkeleton count={3} />
          </div>
        </section>

        {/* Alerts & automation */}
        <section className="hira-card col-span-12 flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-5">
          <div>
            <Skeleton className="h-5 w-36" rounded="sm" />
            <div className="mt-4 space-y-2.5">
              <div className="flex min-h-11 items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5">
                <Skeleton tone="muted" className="h-4 w-28" rounded="sm" />
                <Skeleton tone="muted" className="h-4 w-16" rounded="sm" />
              </div>
              <div className="flex min-h-11 items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-2.5">
                <Skeleton tone="muted" className="h-4 w-32" rounded="sm" />
                <Skeleton tone="muted" className="h-4 w-16" rounded="sm" />
              </div>
            </div>
          </div>

          <div className="mt-5 border-t border-[var(--hira-border)] pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-32" rounded="sm" />
              <Skeleton className="h-4 w-12" rounded="sm" />
            </div>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-3.5 w-40" rounded="sm" />
                <Skeleton className="h-3.5 w-20" rounded="sm" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-3.5 w-36" rounded="sm" />
                <Skeleton className="h-3.5 w-20" rounded="sm" />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export function InvoiceListRowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading invoices"
      className="space-y-3"
    >
      <span className="visually-hidden">Loading invoices...</span>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-5 w-24" rounded="pill" />
                <Skeleton className="h-5 w-28" rounded="pill" />
              </div>
              <Skeleton className="h-5 w-60 max-w-[85%]" rounded="sm" />
              <Skeleton className="h-3.5 w-52 max-w-full" rounded="sm" />
            </div>

            <div className="flex w-full flex-wrap items-center justify-between gap-3 border-t border-[var(--hira-border)] pt-3 sm:w-auto sm:justify-end sm:border-t-0 sm:pt-0">
              <div className="space-y-1.5 sm:text-right">
                <Skeleton className="h-6 w-28 sm:ml-auto" rounded="sm" />
                <Skeleton className="h-3.5 w-24 sm:ml-auto" rounded="sm" />
              </div>
              <div className="flex items-center gap-2">
                <Skeleton className="h-10 w-24" />
                <Skeleton className="h-10 w-24" />
                <Skeleton className="h-11 w-28" />
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function InvoicesSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading invoices page"
      className="space-y-6"
    >
      <span className="visually-hidden">Loading invoices...</span>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-36 sm:h-9" rounded="sm" />
          <Skeleton className="h-4 w-80 max-w-full" rounded="sm" />
        </div>
        <Skeleton className="h-11 w-32" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4 border-b border-[var(--hira-border)] pb-2">
          <Skeleton className="h-6 w-32" rounded="sm" />
          <Skeleton className="h-6 w-24" rounded="sm" />
        </div>
        <Skeleton className="h-11 w-full sm:w-72" />
      </div>

      <InvoiceListRowsSkeleton count={3} />
    </div>
  );
}

export function NewInvoiceSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading invoice builder"
      className="space-y-6"
    >
      <span className="visually-hidden">Loading invoice builder...</span>

      <div className="space-y-2">
        <Skeleton className="h-5 w-28" rounded="sm" />
        <Skeleton className="h-8 w-44 sm:h-9" rounded="sm" />
        <Skeleton className="h-4 w-96 max-w-full" rounded="sm" />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Invoice builder form */}
        <div className="hira-card space-y-6 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-7">
          <div className="space-y-2.5">
            <Skeleton className="h-4 w-36" rounded="sm" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-24" rounded="sm" />
              <Skeleton className="h-11 w-full" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-32" rounded="sm" />
              <Skeleton className="h-24 w-full" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-40" rounded="sm" />
              <Skeleton className="h-11 w-full" />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-20" rounded="sm" />
              <Skeleton className="h-12 w-full" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-20" rounded="sm" />
              <Skeleton className="h-12 w-full" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-24" rounded="sm" />
              <Skeleton className="h-12 w-full" />
            </div>
          </div>

          <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 space-y-3">
            <Skeleton tone="muted" className="h-4 w-36" rounded="sm" />
            <Skeleton tone="muted" className="h-11 w-full" />
            <Skeleton tone="muted" className="h-11 w-full" />
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[var(--hira-border)] pt-5">
            <Skeleton className="h-5 w-32" rounded="sm" />
            <Skeleton className="h-12 w-36" />
          </div>
        </div>

        {/* Right: Live checkout preview */}
        <aside className="xl:col-span-5">
          <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[var(--hira-border)] pb-4">
              <Skeleton className="h-6 w-36" rounded="sm" />
              <Skeleton className="h-5 w-24" rounded="pill" />
            </div>

            <div className="space-y-2">
              <Skeleton className="h-6 w-48" rounded="sm" />
              <Skeleton className="h-3.5 w-64 max-w-full" rounded="sm" />
            </div>

            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 space-y-3">
              <div className="flex items-baseline justify-between">
                <Skeleton tone="muted" className="h-3.5 w-24" rounded="sm" />
                <Skeleton tone="muted" className="h-8 w-32" rounded="sm" />
              </div>
              <div className="flex items-center justify-between">
                <Skeleton tone="muted" className="h-3.5 w-20" rounded="sm" />
                <Skeleton tone="muted" className="h-3.5 w-16" rounded="sm" />
              </div>
            </div>

            <div className="space-y-2">
              <Skeleton className="h-3.5 w-28" rounded="sm" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>

            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <Skeleton tone="muted" className="h-4 w-36" rounded="sm" />
                <Skeleton tone="muted" className="h-5 w-20" rounded="pill" />
              </div>
              <Skeleton tone="muted" className="h-3 w-full" rounded="sm" />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

export function SendAssetsListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading wallet assets"
      className="mt-4 divide-y divide-[var(--hira-border)]"
    >
      <span className="visually-hidden">Loading wallet assets...</span>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-2 last:pb-0"
        >
          <div className="flex items-center gap-3">
            <Skeleton className="h-9 w-9 shrink-0" rounded="full" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-24" rounded="sm" />
              <Skeleton className="h-3 w-32" rounded="sm" />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="space-y-1.5 text-right">
              <Skeleton className="ml-auto h-4 w-20" rounded="sm" />
              <Skeleton className="ml-auto h-3 w-14" rounded="sm" />
            </div>
            <Skeleton className="h-10 w-18" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SendSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading wallet and send page"
      className="space-y-6"
    >
      <span className="visually-hidden">Loading Wallet &amp; Send...</span>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-44 sm:h-9" rounded="sm" />
          <Skeleton className="h-4 w-96 max-w-full" rounded="sm" />
        </div>
        <Skeleton className="h-10 w-36" />
      </div>

      {/* Vault portfolio card */}
      <section className="hira-vault rounded-[var(--hira-radius-card)] border p-6 sm:p-7">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          <div className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton tone="vault" className="h-7 w-28" rounded="pill" />
              <Skeleton tone="vault" className="h-7 w-32" rounded="pill" />
              <Skeleton tone="vault" className="h-7 w-20" rounded="pill" />
            </div>
            <div className="space-y-2">
              <Skeleton tone="vault" className="h-3.5 w-48" rounded="sm" />
              <Skeleton tone="vault" className="h-10 w-44 sm:h-11" rounded="sm" />
              <Skeleton tone="vault" className="h-3.5 w-72 max-w-full" rounded="sm" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 lg:col-span-5">
            <Skeleton tone="vault" className="h-12 w-full" />
            <Skeleton tone="vault" className="h-12 w-full" />
            <Skeleton tone="vault" className="h-12 w-full" />
            <Skeleton tone="vault" className="h-12 w-full" />
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        {/* Assets panel */}
        <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1.5">
              <Skeleton className="h-5 w-28" rounded="sm" />
              <Skeleton className="h-3.5 w-52" rounded="sm" />
            </div>
            <Skeleton className="h-11 w-40" />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {[96, 84, 68, 84, 76, 64].map((w, idx) => (
              <Skeleton
                key={idx}
                className="h-11"
                style={{ width: `${w}px` }}
                rounded="pill"
              />
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-4 py-3">
            <Skeleton tone="muted" className="h-4 w-36" rounded="sm" />
            <Skeleton tone="muted" className="h-4 w-24" rounded="sm" />
          </div>

          <SendAssetsListSkeleton count={4} />
        </section>

        {/* Send / withdraw panel */}
        <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-5 space-y-4">
          <div className="space-y-1.5">
            <Skeleton className="h-5 w-36" rounded="sm" />
            <Skeleton className="h-3.5 w-64 max-w-full" rounded="sm" />
          </div>

          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-40" rounded="sm" />
            <Skeleton className="h-11 w-full" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-36" rounded="sm" />
            <Skeleton className="h-11 w-full" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Skeleton className="h-3.5 w-16" rounded="sm" />
              <Skeleton className="h-11 w-full" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-3.5 w-16" rounded="sm" />
              <Skeleton className="h-11 w-full" />
            </div>
          </div>
          <Skeleton className="h-11 w-full" />
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-24" rounded="sm" />
            <Skeleton className="h-11 w-full" />
          </div>
          <Skeleton className="h-12 w-full" />
        </section>
      </div>
    </div>
  );
}

export function TransactionsListSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading settlement history"
    >
      <span className="visually-hidden">Loading settlement history...</span>

      {/* Mobile card list skeleton */}
      <div className="divide-y divide-[var(--hira-border)] rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] md:hidden">
        {Array.from({ length: Math.min(count, 4) }).map((_, idx) => (
          <div key={idx} className="space-y-3 p-4">
            <div className="flex items-start gap-2.5">
              <Skeleton className="mt-0.5 h-7 w-7 shrink-0" rounded="full" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-4 w-44" rounded="sm" />
                <Skeleton className="h-3 w-36" rounded="sm" />
                <Skeleton className="h-3 w-24" rounded="sm" />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between">
                <Skeleton className="h-3.5 w-14" rounded="sm" />
                <Skeleton className="h-4 w-24" rounded="sm" />
              </div>
              <div className="flex justify-between">
                <Skeleton className="h-3.5 w-12" rounded="sm" />
                <Skeleton className="h-3.5 w-28" rounded="sm" />
              </div>
              <div className="flex justify-between">
                <Skeleton className="h-3.5 w-14" rounded="sm" />
                <Skeleton className="h-5 w-20" rounded="pill" />
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <Skeleton className="h-10 w-28" />
              <Skeleton className="h-10 w-28" />
            </div>
          </div>
        ))}
      </div>

      {/* Desktop table skeleton */}
      <div className="hidden overflow-x-auto rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] md:block">
        <div className="grid grid-cols-12 gap-4 border-b border-[var(--hira-border)] bg-[var(--hira-canvas)] px-4 py-3.5">
          <Skeleton tone="muted" className="col-span-3 h-3.5 w-20" rounded="sm" />
          <Skeleton tone="muted" className="col-span-2 h-3.5 w-16" rounded="sm" />
          <Skeleton tone="muted" className="col-span-2 h-3.5 w-14" rounded="sm" />
          <Skeleton tone="muted" className="col-span-2 h-3.5 w-16" rounded="sm" />
          <Skeleton tone="muted" className="col-span-3 ml-auto h-3.5 w-24" rounded="sm" />
        </div>
        <div className="divide-y divide-[var(--hira-border)]">
          {Array.from({ length: count }).map((_, idx) => (
            <div
              key={idx}
              className="grid grid-cols-12 items-center gap-4 px-4 py-4"
            >
              <div className="col-span-3 flex items-start gap-2.5">
                <Skeleton className="mt-0.5 h-7 w-7 shrink-0" rounded="full" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-36 max-w-full" rounded="sm" />
                  <Skeleton className="h-3 w-28" rounded="sm" />
                  <Skeleton className="h-3 w-20" rounded="sm" />
                </div>
              </div>
              <div className="col-span-2 space-y-1.5">
                <Skeleton className="h-4 w-24" rounded="sm" />
                <Skeleton className="h-3 w-20" rounded="sm" />
              </div>
              <div className="col-span-2 space-y-1.5">
                <Skeleton className="h-3.5 w-24" rounded="sm" />
                <Skeleton className="h-3 w-28" rounded="sm" />
              </div>
              <div className="col-span-2">
                <Skeleton className="h-6 w-20" rounded="pill" />
              </div>
              <div className="col-span-3 flex items-center justify-end gap-2">
                <Skeleton className="h-10 w-24" />
                <Skeleton className="h-10 w-28" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function TransactionsSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading transactions page"
      className="space-y-6"
    >
      <span className="visually-hidden">Loading transactions...</span>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-56" rounded="sm" />
          <Skeleton className="h-4 w-96 max-w-full" rounded="sm" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-10 w-28" />
          <Skeleton className="h-10 w-24" />
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex flex-col gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-11 w-14" rounded="pill" />
          <Skeleton className="h-11 w-16" rounded="pill" />
          <Skeleton className="h-11 w-20" rounded="pill" />
          <Skeleton className="h-11 w-24" rounded="pill" />
          <Skeleton className="h-11 w-24" rounded="pill" />
        </div>
        <Skeleton className="h-11 w-full lg:max-w-xs" />
      </div>

      <TransactionsListSkeleton count={5} />
    </div>
  );
}

export function AgentKeysListSkeleton({ count = 2 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading API keys"
      className="mt-4 divide-y divide-[var(--hira-border)]"
    >
      <span className="visually-hidden">Loading API keys...</span>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
        >
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-4 w-32" rounded="sm" />
              <Skeleton className="h-5 w-24" rounded="sm" />
              <Skeleton className="h-5 w-16" rounded="pill" />
            </div>
            <Skeleton className="h-3.5 w-52" rounded="sm" />
          </div>
          <Skeleton className="h-10 w-20" />
        </div>
      ))}
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading workspace settings"
      className="space-y-6"
    >
      <span className="visually-hidden">Loading workspace settings...</span>

      <div className="space-y-2">
        <Skeleton className="h-8 w-52 sm:h-9" rounded="sm" />
        <Skeleton className="h-4 w-96 max-w-full" rounded="sm" />
      </div>

      {/* 4-tab bar */}
      <div className="flex flex-nowrap gap-3 overflow-x-auto border-b border-[var(--hira-border)] pb-2.5">
        <Skeleton className="h-7 w-32 shrink-0" rounded="sm" />
        <Skeleton className="h-7 w-32 shrink-0" rounded="sm" />
        <Skeleton className="h-7 w-32 shrink-0" rounded="sm" />
        <Skeleton className="h-7 w-24 shrink-0" rounded="sm" />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        <div className="hira-card space-y-5 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-8">
          <div className="space-y-1.5">
            <Skeleton className="h-6 w-48" rounded="sm" />
            <Skeleton className="h-4 w-80 max-w-full" rounded="sm" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Skeleton className="h-13 w-full" />
            <Skeleton className="h-13 w-full" />
          </div>

          <div className="space-y-1.5">
            <Skeleton className="h-4 w-28" rounded="sm" />
            <Skeleton className="h-11 w-full" />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-16" rounded="sm" />
              <Skeleton className="h-11 w-full" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-28" rounded="sm" />
              <Skeleton className="h-11 w-full" />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-36" rounded="sm" />
              <Skeleton className="h-12 w-full" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-36" rounded="sm" />
              <Skeleton className="h-12 w-full" />
            </div>
          </div>

          <Skeleton className="h-11 w-44" />
        </div>

        <aside className="space-y-4 xl:col-span-4">
          <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 space-y-3">
            <Skeleton className="h-5 w-24" rounded="sm" />
            <Skeleton className="h-3.5 w-full" rounded="sm" />
            <Skeleton className="h-11 w-full" />
          </section>

          <section className="hira-vault rounded-[var(--hira-radius-card)] border p-6 space-y-4">
            <Skeleton tone="vault" className="h-5 w-36" rounded="sm" />
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Skeleton tone="vault" className="h-3.5 w-16" rounded="sm" />
                <Skeleton tone="vault" className="h-3.5 w-20" rounded="sm" />
              </div>
              <div className="flex items-center justify-between">
                <Skeleton tone="vault" className="h-3.5 w-24" rounded="sm" />
                <Skeleton tone="vault" className="h-3.5 w-24" rounded="sm" />
              </div>
              <div className="flex items-center justify-between">
                <Skeleton tone="vault" className="h-3.5 w-20" rounded="sm" />
                <Skeleton tone="vault" className="h-3.5 w-36" rounded="sm" />
              </div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

export function WorkspaceRouteSkeleton({
  pathname,
}: {
  pathname: string | null;
}) {
  if (!pathname || pathname === "/dashboard") {
    return <DashboardSkeleton />;
  }
  if (pathname === "/invoices/new") {
    return <NewInvoiceSkeleton />;
  }
  if (pathname === "/invoices" || pathname.startsWith("/invoices/")) {
    return <InvoicesSkeleton />;
  }
  if (pathname === "/send" || pathname.startsWith("/send/")) {
    return <SendSkeleton />;
  }
  if (pathname === "/transactions" || pathname.startsWith("/transactions/")) {
    return <TransactionsSkeleton />;
  }
  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    return <SettingsSkeleton />;
  }
  return <DashboardSkeleton />;
}

/**
 * Mirrors WorkspaceShell (desktop 240px sidebar + mobile top bar + footer)
 * while WorkspaceProvider verifies auth/session on initial workspace load.
 */
export function WorkspaceShellSkeleton({
  pathname,
}: {
  pathname: string | null;
}) {
  return (
    <div className="min-h-dvh bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />

      {/* Desktop sidebar skeleton */}
      <aside
        aria-hidden="true"
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[240px] lg:flex-col lg:border-r lg:border-[var(--hira-border)] lg:bg-[var(--hira-surface)]"
      >
        <div className="flex h-full flex-col">
          <div className="px-4 pt-5 pb-4">
            <div className="inline-flex min-h-11 items-center">
              <HiraLogo size={26} />
            </div>
            <Skeleton className="mt-3 h-13 w-full" />
            <Skeleton className="mt-3 h-11 w-full" />
          </div>

          <div className="flex-1 space-y-5 px-3 py-2">
            <div className="space-y-1.5">
              <Skeleton className="mx-3 h-3 w-18" rounded="sm" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="mx-3 h-3 w-16" rounded="sm" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="mx-3 h-3 w-16" rounded="sm" />
              <Skeleton className="h-11 w-full" />
            </div>
          </div>

          <div className="border-t border-[var(--hira-border)] p-3 space-y-2.5">
            <div className="hira-vault rounded-[var(--hira-radius-control)] border p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Skeleton tone="vault" className="h-6 w-28" rounded="sm" />
                <Skeleton tone="vault" className="h-5 w-14" rounded="pill" />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Skeleton tone="vault" className="h-11 w-full" rounded="sm" />
                <Skeleton tone="vault" className="h-11 w-full" rounded="sm" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile sticky top bar skeleton */}
      <header
        aria-hidden="true"
        className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 sm:px-4 lg:hidden"
      >
        <div className="flex items-center gap-2">
          <Skeleton className="h-11 w-11" />
          <HiraLogo size={22} />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-11 w-11 min-[390px]:w-24" />
          <Skeleton className="h-11 w-20 sm:w-28" />
        </div>
      </header>

      <div className="flex min-h-dvh flex-col lg:pl-[240px]">
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          <WorkspaceRouteSkeleton pathname={pathname} />
        </main>

        <footer
          aria-hidden="true"
          className="border-t border-[var(--hira-border)] bg-[var(--hira-surface)]"
        >
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <HiraLogo size={22} />
              <Skeleton className="h-3.5 w-60 max-w-full" rounded="sm" />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <Skeleton className="h-3.5 w-20" rounded="sm" />
              <Skeleton className="h-3.5 w-24" rounded="sm" />
              <Skeleton className="h-3.5 w-12" rounded="sm" />
              <Skeleton className="h-3.5 w-14" rounded="sm" />
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

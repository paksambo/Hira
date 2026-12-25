import Link from "next/link";
import { ArrowRight, CheckCircle2, Lock, ShieldCheck } from "lucide-react";
import { HiraLogo } from "@/components/ui/hira-logo";
import { PublicFooter } from "@/components/ui/public-footer";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />

      <header className="border-b border-[var(--hira-border)] bg-[var(--hira-surface)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4">
          <Link
            href="/"
            aria-label="Hira home"
            className="inline-flex min-h-11 items-center"
          >
            <HiraLogo size={28} priority />
          </Link>

          <nav aria-label="Primary" className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/opportunities"
              className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] px-3 text-sm font-medium text-[var(--hira-ink-secondary)] transition-colors hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
            >
              Opportunities
            </Link>
            <ThemeToggle variant="compact" className="min-h-11" />
            <Link
              href="/auth"
              className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-4 py-2 text-sm font-medium text-[var(--hira-cta-text)] transition-colors hover:bg-[var(--hira-cta-hover)]"
            >
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-5xl flex-1 items-center px-4 py-12 sm:px-6 sm:py-20"
      >
        <div className="grid w-full gap-10 lg:grid-cols-12 lg:items-center">
          <section className="lg:col-span-7">
            <h1 className="font-display text-4xl font-bold tracking-tight text-[var(--hira-ink)] sm:text-5xl">
              Global remote work and instant cross-border payouts.
            </h1>

            <p className="mt-5 max-w-[60ch] text-base leading-relaxed text-[var(--hira-ink-secondary)] sm:text-lg">
              Discover curated remote roles, protect unpaid previews until
              settlement clears, and send or receive cross-border stablecoins at
              a flat 0.3% fee.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/auth"
                className="inline-flex min-h-12 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-6 py-3 text-sm font-medium text-[var(--hira-cta-text)] transition-colors hover:bg-[var(--hira-cta-hover)]"
              >
                Open Workspace
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/opportunities"
                className="inline-flex min-h-12 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-5 py-3 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
              >
                Browse Opportunities
              </Link>
            </div>

            <dl className="mt-10 grid grid-cols-1 gap-4 border-t border-[var(--hira-border)] pt-6 sm:grid-cols-3">
              <div>
                <dt className="text-xs font-medium text-[var(--hira-ink-muted)]">
                  Platform fee
                </dt>
                <dd className="tabular-money mt-1 font-display text-base font-bold text-[var(--hira-ink)]">
                  0.3% flat
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[var(--hira-ink-muted)]">
                  Supported rails
                </dt>
                <dd className="mt-1 font-display text-base font-bold text-[var(--hira-ink)]">
                  5 EVM networks
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[var(--hira-ink-muted)]">
                  Custody model
                </dt>
                <dd className="mt-1 font-display text-base font-bold text-[var(--hira-ink)]">
                  Non-custodial
                </dd>
              </div>
            </dl>
          </section>

          <aside className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 lg:col-span-5">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--hira-border)] pb-4">
              <div className="flex items-center gap-2">
                <HiraLogo size={22} variant="icon" />
                <h2 className="font-display text-base font-semibold text-[var(--hira-ink)]">
                  Hira Settlement Preview
                </h2>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--hira-status-paid-fg)]">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--hira-accent)]"
                  aria-hidden="true"
                />
                0.3% flat
              </span>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-[var(--hira-ink-secondary)]">
              Illustrative $1,000.00 cross-border invoice settled on Hira.
              Network gas is quoted live before signing.
            </p>

            <dl className="mt-4 divide-y divide-[var(--hira-border)] text-sm">
              <div className="flex items-center justify-between py-3">
                <dt className="text-[var(--hira-ink-secondary)]">
                  Invoice amount
                </dt>
                <dd className="tabular-money font-medium text-[var(--hira-ink)]">
                  $1,000.00
                </dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="font-medium text-[var(--hira-ink)]">
                  Hira flat fee (0.3%)
                </dt>
                <dd className="tabular-money font-semibold text-[var(--hira-accent-text)]">
                  $3.00
                </dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-[var(--hira-ink-secondary)]">
                  Recipient receives
                </dt>
                <dd className="tabular-money font-semibold text-[var(--hira-ink)]">
                  $1,000.00
                </dd>
              </div>
            </dl>

            <ul className="mt-4 space-y-2.5 border-t border-[var(--hira-border)] pt-4 text-xs text-[var(--hira-ink-secondary)]">
              <li className="flex items-start gap-2.5">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-accent)]"
                  aria-hidden="true"
                />
                <span>
                  Deposit, send, or invoice across USDC, USDT, DAI, and IDRX.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Lock
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-ink)]"
                  aria-hidden="true"
                />
                <span>
                  Deliverable links stay encrypted until invoice settlement.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-ink)]"
                  aria-hidden="true"
                />
                <span>
                  Sequential milestone invoicing and on-demand PDF receipts.
                </span>
              </li>
            </ul>
          </aside>
        </div>
      </main>

      <PublicFooter maxWidth="5xl" />
    </div>
  );
}

import Link from "next/link";
import { ArrowRight, CheckCircle2, Lock, ShieldCheck } from "lucide-react";
import { HiraLogo } from "@/components/ui/hira-logo";
import { PublicFooter } from "@/components/ui/public-footer";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { TokenIcon } from "@/components/ui/token-icon";

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />

      <header className="border-b border-[var(--hira-border)] bg-[var(--hira-surface)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4">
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
        className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-12 sm:px-6 sm:py-16 lg:py-20"
      >
        <div className="grid w-full gap-10 lg:grid-cols-12 lg:items-center lg:gap-12">
          <section className="hira-bento-item lg:col-span-7" style={{ "--stagger-index": 0 } as React.CSSProperties}>
            <h1 className="font-display text-[clamp(2.25rem,1.6rem+2.3vw,3.35rem)] font-bold leading-[1.08] tracking-tight text-[var(--hira-ink)]">
              Remote work and cross-border invoices that unlock files only when
              paid.
            </h1>

            <p className="mt-5 max-w-[58ch] text-base leading-relaxed text-[var(--hira-ink-secondary)] sm:text-lg">
              Post or apply for remote bounties and contracts, keep deliverables
              encrypted until payment settles, and pay in USDC, USDT, DAI, or
              IDRX across five networks.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/auth"
                className="inline-flex min-h-12 items-center gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-accent-bg)] px-6 py-3 text-sm font-semibold text-[var(--hira-accent-fg)] transition-[background-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:bg-[var(--hira-accent-hover)] active:scale-[0.985]"
              >
                Open workspace
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/opportunities"
                className="inline-flex min-h-12 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-5 py-3 text-sm font-medium text-[var(--hira-ink)] transition-[background-color,border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:border-[var(--hira-border-hover)] hover:bg-[var(--hira-subtle)] active:scale-[0.985]"
              >
                Browse opportunities
              </Link>
            </div>

            <dl className="mt-10 grid grid-cols-1 gap-4 border-t border-[var(--hira-border)] pt-6 sm:grid-cols-3">
              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4">
                <dt className="text-xs font-medium text-[var(--hira-ink-muted)]">
                  Hira fee
                </dt>
                <dd className="tabular-money mt-1 font-display text-lg font-bold text-[var(--hira-accent-text)]">
                  0% direct transfers · 0.3% swaps &amp; bridges
                </dd>
              </div>
              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4">
                <dt className="text-xs font-medium text-[var(--hira-ink-muted)]">
                  Supported networks
                </dt>
                <dd className="mt-1 font-display text-lg font-bold text-[var(--hira-ink)]">
                  5 networks
                  <span className="mt-0.5 block font-sans text-xs font-normal text-[var(--hira-ink-secondary)]">
                    Ethereum, Base, Arbitrum, Polygon, BNB
                  </span>
                </dd>
              </div>
              <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4">
                <dt className="text-xs font-medium text-[var(--hira-ink-muted)]">
                  Custody
                </dt>
                <dd className="mt-1 font-display text-lg font-bold text-[var(--hira-ink)]">
                  Non-custodial
                  <span className="mt-0.5 block font-sans text-xs font-normal text-[var(--hira-ink-secondary)]">
                    Your wallet, never held by Hira
                  </span>
                </dd>
              </div>
            </dl>
          </section>

          <aside
            className="hira-vault hira-bento-item rounded-[var(--hira-radius-card)] border p-6 sm:p-7 lg:col-span-5"
            style={{ "--stagger-index": 1 } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--hira-vault-border)] pb-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)]">
                  <HiraLogo size={20} variant="icon" tone="dark" />
                </span>
                <h2 className="font-display text-base font-semibold text-[var(--hira-vault-fg)]">
                  Hira settlement preview
                </h2>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-[var(--hira-radius-pill)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--hira-promo-accent)]">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--hira-promo-accent)]"
                  aria-hidden="true"
                />
                0% direct transfers · 0.3% swaps &amp; bridges
              </span>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-[var(--hira-vault-muted)]">
              Example swap or cross-chain $1,000.00 invoice breakdown (0.3%
              grossed up so the recipient receives the exact amount).
              Same-network, same-token direct transfers carry a 0% Hira fee;
              network gas is quoted live before you sign.
            </p>

            <dl className="mt-4 divide-y divide-[var(--hira-vault-border)] text-sm">
              <div className="flex items-center justify-between py-3">
                <dt className="text-[var(--hira-vault-muted)]">
                  Invoice amount
                </dt>
                <dd className="tabular-money font-medium text-[var(--hira-vault-fg)]">
                  $1,000.00
                </dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="font-medium text-[var(--hira-vault-fg)]">
                  Hira swap/bridge fee (0.3%)
                </dt>
                <dd className="tabular-money font-semibold text-[var(--hira-promo-accent)]">
                  $3.01
                </dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-[var(--hira-vault-muted)]">
                  Payer sends
                </dt>
                <dd className="tabular-money font-medium text-[var(--hira-vault-fg)]">
                  $1,003.01
                </dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-[var(--hira-vault-muted)]">
                  Recipient receives
                </dt>
                <dd className="tabular-money font-semibold text-[var(--hira-vault-fg)]">
                  $1,000.00
                </dd>
              </div>
            </dl>

            <ul className="mt-4 space-y-2.5 border-t border-[var(--hira-vault-border)] pt-4 text-xs text-[var(--hira-vault-muted)]">
              <li className="flex items-start gap-2.5">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-promo-accent)]"
                  aria-hidden="true"
                />
                <div className="space-y-2">
                  <span>
                    Deposit, top up, or withdraw across supported stablecoins.
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(["USDC", "USDT", "DAI", "IDRX"] as const).map((sym) => (
                      <span
                        key={sym}
                        className="inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--hira-vault-fg)]"
                      >
                        <TokenIcon symbol={sym} size={14} />
                        {sym}
                      </span>
                    ))}
                  </div>
                </div>
              </li>
              <li className="flex items-start gap-2.5">
                <Lock
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-vault-fg)]"
                  aria-hidden="true"
                />
                <span>
                  Deliverable links stay encrypted until invoice settlement.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hira-vault-fg)]"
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

      <PublicFooter maxWidth="6xl" />
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, FileCheck2, Lock, ShieldCheck } from "lucide-react";
import { JsonLd } from "@/components/seo/json-ld";
import { HiraLogo } from "@/components/ui/hira-logo";
import { PublicFooter } from "@/components/ui/public-footer";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { TokenIcon } from "@/components/ui/token-icon";
import {
  buildOrganizationJsonLd,
  buildSoftwareAppJsonLd,
  buildWebsiteJsonLd,
  DEFAULT_SEO_DESCRIPTION,
  DEFAULT_SEO_TITLE,
} from "@/lib/seo";

export const metadata: Metadata = {
  title: {
    absolute: DEFAULT_SEO_TITLE,
  },
  description: DEFAULT_SEO_DESCRIPTION,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    url: "/",
    title: DEFAULT_SEO_TITLE,
    description: DEFAULT_SEO_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_SEO_TITLE,
    description: DEFAULT_SEO_DESCRIPTION,
  },
};

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <JsonLd
        data={[
          buildOrganizationJsonLd(),
          buildWebsiteJsonLd(),
          buildSoftwareAppJsonLd(),
        ]}
      />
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

            <dl className="mt-10 grid grid-cols-1 divide-y divide-[var(--hira-border)] border-t border-[var(--hira-border)] pt-6 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="pb-4 sm:pr-5 sm:pb-0">
                <dt className="text-xs font-medium text-[var(--hira-ink-muted)]">
                  Settlement fee
                </dt>
                <dd className="tabular-money mt-1 font-display text-sm font-bold leading-snug text-[var(--hira-accent-text)]">
                  0% direct transfers · 0.3% swaps &amp; bridges
                </dd>
              </div>
              <div className="py-4 sm:px-5 sm:py-0">
                <dt className="text-xs font-medium text-[var(--hira-ink-muted)]">
                  Networks
                </dt>
                <dd className="mt-1 text-sm font-semibold text-[var(--hira-ink)]">
                  5 EVM chains
                  <span className="mt-0.5 block font-sans text-xs font-normal text-[var(--hira-ink-secondary)]">
                    Ethereum, Base, Arbitrum, Polygon, BNB
                  </span>
                </dd>
              </div>
              <div className="pt-4 sm:pl-5 sm:pt-0">
                <dt className="text-xs font-medium text-[var(--hira-ink-muted)]">
                  Custody model
                </dt>
                <dd className="mt-1 text-sm font-semibold text-[var(--hira-ink)]">
                  Non-custodial
                  <span className="mt-0.5 block font-sans text-xs font-normal text-[var(--hira-ink-secondary)]">
                    Direct wallet-to-wallet settlement
                  </span>
                </dd>
              </div>
            </dl>
          </section>

          <aside
            aria-label="Example payment-gated milestone invoice"
            className="hira-vault hira-bento-item rounded-[var(--hira-radius-card)] border p-6 sm:p-7 lg:col-span-5"
            style={{ "--stagger-index": 1 } as React.CSSProperties}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hira-vault-border)] pb-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)]">
                  <HiraLogo size={20} variant="icon" tone="dark" />
                </span>
                <div>
                  <h2 className="font-display text-base font-semibold text-[var(--hira-vault-fg)]">
                    Payment-gated handover
                  </h2>
                  <p className="text-xs text-[var(--hira-vault-muted)]">
                    Example 2-stage invoice · Base USDC
                  </p>
                </div>
              </div>
              <span className="tabular-money text-xs font-medium text-[var(--hira-promo-accent)]">
                $1,000.00
              </span>
            </div>

            <ol className="mt-4 space-y-3">
              <li className="rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[var(--hira-vault-muted)]">
                      Milestone 1 of 2
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-[var(--hira-vault-fg)]">
                      System wireframes &amp; tokens
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="tabular-money block text-sm font-semibold text-[var(--hira-vault-fg)]">
                      400.00 USDC
                    </span>
                    <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-[var(--hira-promo-accent)]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Settled
                    </span>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--hira-vault-border)] pt-2.5 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--hira-promo-accent)]">
                    <FileCheck2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Deliverable unlocked
                  </span>
                  <span className="tabular-money text-xs text-[var(--hira-vault-muted)]">
                    PDF receipt · SHA-256
                  </span>
                </div>
              </li>

              <li className="rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)]/55 p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[var(--hira-vault-muted)]">
                      Milestone 2 of 2
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-[var(--hira-vault-fg)]">
                      Production handoff files
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="tabular-money block text-sm font-semibold text-[var(--hira-vault-fg)]">
                      600.00 USDC
                    </span>
                    <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-[var(--hira-vault-muted)]">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      Locked
                    </span>
                  </div>
                </div>
                <p className="mt-3 border-t border-[var(--hira-vault-border)] pt-2.5 text-xs text-[var(--hira-vault-muted)]">
                  Encrypted with AES-256-GCM. Unlocks automatically once on-chain
                  settlement confirms.
                </p>
              </li>
            </ol>

            <div className="mt-4 space-y-3 border-t border-[var(--hira-vault-border)] pt-4 text-xs text-[var(--hira-vault-muted)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[var(--hira-vault-fg)]">
                  <ShieldCheck
                    className="h-4 w-4 shrink-0 text-[var(--hira-promo-accent)]"
                    aria-hidden="true"
                  />
                  0% direct transfers · 0.3% swaps &amp; bridges
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(["USDC", "USDT", "DAI", "IDRX"] as const).map((sym) => (
                  <span
                    key={sym}
                    className="inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--hira-vault-fg)]"
                  >
                    <TokenIcon symbol={sym} size={14} />
                    {sym}
                  </span>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </main>

      <PublicFooter maxWidth="6xl" />
    </div>
  );
}

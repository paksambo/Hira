import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/seo/json-ld";
import { PublicDocShell } from "@/components/ui/public-doc-shell";
import { buildBreadcrumbJsonLd } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms of Service governing use of the Hira remote work workspace and non-custodial settlement software.",
  alternates: {
    canonical: "/terms",
  },
  openGraph: {
    type: "article",
    url: "/terms",
    title: "Terms of Service | Hira",
    description:
      "Terms of Service governing use of the Hira remote work workspace and non-custodial settlement software.",
  },
};

export default function TermsPage() {
  return (
    <PublicDocShell activePath="/terms">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Terms of Service", path: "/terms" },
        ])}
      />
      <header className="border-b border-[var(--hira-border)] pb-6">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--hira-ink)] sm:text-3xl">
          Terms of Service
        </h1>
        <p className="mt-2 text-xs text-[var(--hira-ink-muted)]">
          Last updated: December 26, 2026
        </p>
      </header>

      <div className="mt-8 max-w-[58ch] space-y-7 text-sm leading-relaxed text-[var(--hira-ink-secondary)]">
        <section>
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            1. Non-custodial software scope
          </h2>
          <p className="mt-2">
            Hira provides workspace, invoicing, opportunity discovery, and
            payment-routing software for remote talent and hiring teams. Hira is
            strictly non-custodial: Hira does not take custody of digital
            assets, does not act as a bank, money transmitter, or custodial intermediary,
            and cannot reverse, modify, or recover confirmed blockchain
            transactions.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            2. Wallets, keys, and transaction verification
          </h2>
          <p className="mt-2">
            You are solely responsible for safeguarding your wallet credentials,
            private keys, recovery methods, and connected accounts. Before
            signing any transaction, verify the recipient wallet address,
            network, asset, and amount shown in your wallet prompt. Sending
            assets on unsupported networks or to incorrect addresses may result
            in permanent loss.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            3. Platform fees and third-party routing
          </h2>
          <p className="mt-2">
            Same-network, same-token direct ERC-20 transfers carry a 0% Hira
            platform fee. Token swaps and cross-chain bridges routed through
            supported third-party liquidity providers (such as LI.FI) include a
            0.3% Hira fee, disclosed in each live quote before signing, in
            addition to standard blockchain gas fees and market slippage.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            4. Opportunities, deliverables, and handover links
          </h2>
          <p className="mt-2">
            Hiring teams and talent are responsible for the scope, intellectual
            property rights, quality, and tax compliance of engagements arranged
            through Hira. Deliverable handover links must use HTTPS on Hira&apos;s
            supported cloud hosts and must not contain malware, illegal content,
            or misleading placeholders. Unlocking occurs automatically upon
            verified on-chain settlement of the linked invoice or milestone.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            5. AI agent API keys
          </h2>
          <p className="mt-2">
            API keys created under Settings are limited to read and draft
            operations (browsing opportunities, reading invoice states, drafting
            payment links, and submitting proposals). You are responsible for
            actions taken with keys issued from your account and should revoke
            any compromised key immediately.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            6. Compliance and prohibited activity
          </h2>
          <p className="mt-2">
            You may not use Hira to evade applicable sanctions, launder funds,
            distribute malicious software, abuse rate limits, or attempt to
            bypass payment verification controls. Hira screens payment routes
            against sanctions lists and may restrict access where required by
            law.
          </p>
        </section>

        <section className="border-t border-[var(--hira-border)] pt-6 text-xs text-[var(--hira-ink-muted)]">
          <p>
            See also our{" "}
            <Link href="/privacy" className="font-medium text-[var(--hira-ink)] underline">
              Privacy Policy
            </Link>{" "}
            and{" "}
            <Link href="/help" className="font-medium text-[var(--hira-ink)] underline">
              Help &amp; Settlement Guide
            </Link>
            .
          </p>
        </section>
      </div>
    </PublicDocShell>
  );
}

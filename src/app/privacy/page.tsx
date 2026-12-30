import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/seo/json-ld";
import { PublicDocShell } from "@/components/ui/public-doc-shell";
import { buildBreadcrumbJsonLd } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How Hira collects, encrypts, stores, and protects account, invoice, and handover data.",
  alternates: {
    canonical: "/privacy",
  },
  openGraph: {
    type: "article",
    url: "/privacy",
    title: "Privacy Policy | Hira",
    description:
      "How Hira collects, encrypts, stores, and protects account, invoice, and handover data.",
  },
};

export default function PrivacyPage() {
  return (
    <PublicDocShell activePath="/privacy">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Privacy Policy", path: "/privacy" },
        ])}
      />
      <header className="border-b border-[var(--hira-border)] pb-6">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--hira-ink)] sm:text-3xl">
          Privacy Policy
        </h1>
        <p className="mt-2 text-xs text-[var(--hira-ink-muted)]">
          Last updated: December 26, 2026
        </p>
      </header>

      <div className="mt-8 max-w-[58ch] space-y-7 text-sm leading-relaxed text-[var(--hira-ink-secondary)]">
        <section>
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            1. Information Hira stores
          </h2>
          <p className="mt-2">
            When you create a Hira workspace, we store the profile information
            you provide (display name, company name, optional contact email or
            Telegram handle, workspace mode, and default payout chain and
            asset), your linked wallet address, invoices and milestones you
            create, opportunity listings, proposals, and payment tracking
            records required to verify settlement and generate PDF receipts.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            2. Encrypted deliverable handovers
          </h2>
          <p className="mt-2">
            Deliverable URLs and access notes attached to invoices or bounty
            submissions are encrypted at rest using AES-256-GCM bound to the
            specific milestone or submission record. Decrypted links are served
            only after verified on-chain settlement to authorized parties (or to
            a guest payer who proves control of the paying wallet via EIP-191
            signature).
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            3. Public blockchain data
          </h2>
          <p className="mt-2">
            Wallet addresses, token amounts, and transaction hashes submitted to
            Ethereum, Arbitrum, BNB Smart Chain, Base, or Polygon are recorded
            on public, immutable blockchains outside Hira&apos;s control and cannot
            be erased once confirmed.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            4. Third-party infrastructure
          </h2>
          <p className="mt-2">
            Hira relies on specialized infrastructure providers to operate:
            Privy for sign-in and optional embedded wallet management (loaded
            only when you leave the public landing page), LI.FI for swap and
            cross-chain quotes, public EVM RPC endpoints to verify on-chain
            receipts, and Telegram&apos;s Bot API only if you explicitly connect
            Telegram settlement alerts in Settings.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
            5. Your controls
          </h2>
          <p className="mt-2">
            You can update your profile and contact details, disconnect Telegram
            notifications, and revoke AI agent API keys at any time inside{" "}
            <Link href="/settings" className="font-medium text-[var(--hira-ink)] underline">
              Settings
            </Link>
            . Private keys for built-in wallets remain under your control and
            are never stored in Hira&apos;s database.
          </p>
        </section>

        <section className="border-t border-[var(--hira-border)] pt-6 text-xs text-[var(--hira-ink-muted)]">
          <p>
            See also our{" "}
            <Link href="/terms" className="font-medium text-[var(--hira-ink)] underline">
              Terms of Service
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

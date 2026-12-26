import type { Metadata } from "next";
import Link from "next/link";
import { PublicDocShell } from "@/components/ui/public-doc-shell";

export const metadata: Metadata = {
  title: "Help & Settlement Guide | Hira",
  description:
    "Plain-English guide to Hira's non-custodial wallet, fee model, exact ERC-20 approvals, IDRX conversion, and payment-gated deliverable handover.",
};

const HELP_SECTIONS = [
  {
    id: "wallet",
    title: "Built-in non-custodial wallet vs. external wallet",
    body: [
      "Hira is non-custodial software: Hira never holds your funds, freezes balances, or moves tokens without a signature from your wallet.",
      "If you sign in with Google or email, Hira automatically provisions a built-in Ethereum-compatible wallet through Privy so you do not need a browser extension. You can also connect an existing wallet (such as MetaMask or Coinbase Wallet) at sign-in or checkout.",
      "To back up your built-in wallet private key, open Settings and go to the Wallet & security tab.",
    ],
  },
  {
    id: "fees",
    title: "Fee structure: 0% direct transfers, 0.3% swaps & bridges",
    body: [
      "Direct same-network, same-token transfers (for example, USDC on Base to USDC on Base) carry a 0% Hira platform fee. You only pay the standard blockchain network gas fee.",
      "Swaps between different assets (such as USDC to IDRX) and cross-chain bridges (such as Arbitrum to Base) include a 0.3% Hira routing fee, shown explicitly on your quote before you sign. Routes whose price impact exceeds 2.0% are blocked automatically.",
    ],
  },
  {
    id: "approvals",
    title: "Exact ERC-20 token approvals (never unlimited)",
    body: [
      "When paying via a swap or cross-chain bridge, your wallet prompts for an ERC-20 token approval before the transfer. Hira requests approval for the exact quote amount only, never unlimited MAX_UINT256 spending.",
      "Quotes stay valid for 45 seconds. If less than 15 seconds remain before you approve, refresh the quote first so your approval matches the live rate.",
    ],
  },
  {
    id: "idrx",
    title: "IDRX (Indonesian Rupiah) & global cross-currency checkout",
    body: [
      "Freelancers and studios in Indonesia can issue invoices settled in IDRX on Base, Polygon, or BNB Smart Chain.",
      "International clients do not need to hold IDRX. At checkout, Hira detects if the connected wallet holds 0 IDRX and offers one-click payment in USDC, USDT, or DAI, converting automatically so the recipient receives the exact IDRX total.",
    ],
  },
  {
    id: "handover",
    title: "Payment-gated deliverable handover & bounty protection",
    body: [
      "Deliverable links attached to invoices or bounty submissions are encrypted at rest with AES-256-GCM and restricted to HTTPS links on supported cloud hosts (Google Drive, Dropbox, Figma, GitHub, Notion, Loom, and Vimeo).",
      "On bounties, public previews are watermarked with a SHA-256 authorship proof while master deliverables remain encrypted until the winner invoice settles on-chain. Guest payers who verify their paying wallet signature at checkout unlock the deliverable directly on the payment page without needing a Hira account.",
    ],
  },
  {
    id: "networks",
    title: "Supported networks & whitelisted stablecoins",
    body: [
      "Hira supports five EVM networks: Ethereum, Arbitrum One, BNB Smart Chain, Base (default), and Polygon.",
      "Whitelisted stablecoins are USDC, USDT, and DAI across all five networks, plus IDRX on Base, Polygon, and BNB Smart Chain. Sending unsupported tokens or using an unsupported network can result in permanent loss of funds.",
    ],
  },
  {
    id: "agents",
    title: "AI agent API keys (read & draft only)",
    body: [
      "Scoped Bearer API keys generated in Settings allow AI assistants to browse opportunities, inspect invoice status, draft hosted payment links, and submit contract proposals.",
      "AI agents can never sign blockchain transactions, broadcast payouts, or decrypt protected master deliverables. A human always reviews and signs on-chain settlement.",
    ],
  },
] as const;

export default function HelpPage() {
  return (
    <PublicDocShell activePath="/help">
      <header className="border-b border-[var(--hira-border)] pb-6">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--hira-ink)] sm:text-3xl">
          Help &amp; settlement guide
        </h1>
        <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-[var(--hira-ink-secondary)]">
          How wallets, fees, exact approvals, IDRX conversion, and payment-gated
          deliverables work in Hira.
        </p>

        <nav aria-label="Help topics" className="mt-4 flex flex-wrap gap-2">
          {HELP_SECTIONS.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 text-xs font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
            >
              {section.title.split(":")[0]}
            </a>
          ))}
        </nav>
      </header>

      <div className="mt-8 space-y-8">
        {HELP_SECTIONS.map((section) => (
          <section key={section.id} id={section.id} className="scroll-mt-8">
            <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
              {section.title}
            </h2>
            <div className="mt-2.5 max-w-[68ch] space-y-2.5 text-sm leading-relaxed text-[var(--hira-ink-secondary)]">
              {section.body.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </section>
        ))}
      </div>

      <section className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hira-border)] pt-6 text-xs text-[var(--hira-ink-secondary)]">
        <span>
          Looking for legal terms or data handling details?
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/terms"
            className="inline-flex min-h-11 items-center font-medium text-[var(--hira-ink)] underline"
          >
            Terms of Service
          </Link>
          <Link
            href="/privacy"
            className="inline-flex min-h-11 items-center font-medium text-[var(--hira-ink)] underline"
          >
            Privacy Policy
          </Link>
        </div>
      </section>
    </PublicDocShell>
  );
}

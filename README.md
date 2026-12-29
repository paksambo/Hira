# Hira

**Global remote talent & freelance workspace with non-custodial cross-border stablecoin settlement.**

Hira brings remote work discovery, payment-gated deliverable handover, milestone invoicing, and cross-chain stablecoin settlement into a single workspace—with **0% platform fee on direct transfers** and **0.3% on swaps & cross-chain bridges**.

---

## Key Features

- **Unified Talent & Company Workspace** — Switch seamlessly between `TALENT` and `COMPANY` modes from one account with Privy authentication (Wallet, Google, or Email) and automatic embedded EVM wallet provisioning.
- **Opportunities Feed & Native Hiring** — Combines native Hira listings (`BOUNTY`, `CONTRACT`, `FREELANCE`, `REMOTE`) with external remote listings synced from RemoteOK, Remotive, and WeWorkRemotely. Includes optional on-chain proof-of-funds verification on native postings.
- **Cross-Border Invoicing & Hosted Checkout (`/pay/[slug]`)** — Create `FULL` or sequential `MILESTONE` (2–5 milestones) invoices with configurable expiry. Supports direct same-chain transfers (0% Hira fee) as well as same-chain swaps and cross-chain bridges routed via LI.FI (0.3% integrator fee).
- **Payment-Gated Deliverable Handover** — Master deliverable links and notes are encrypted at rest with `AES-256-GCM`, restricted to allowlisted HTTPS cloud domains (`drive.google.com`, `dropbox.com`, `figma.com`, `github.com`, `notion.so`, `loom.com`, `vimeo.com`), and unlocked only after verified on-chain settlement. Bounty submissions also support watermarked previews and `SHA-256` content fingerprints.
- **Direct Payouts & PDF Receipts** — Execute direct wallet-to-wallet stablecoin transfers (`/send`), inspect unified transaction history (`/transactions`), and download on-demand PDF receipts (`/api/receipt/[attemptId]`).
- **Telegram Alerts & Mini App (`/tg`)** — Link a Telegram account via tokenized deep-link for settlement and workspace notifications, plus a Telegram Mini App view.
- **Read-and-Draft-Only AI Agent API (`/agent-spec`, `/skill.md`)** — Issue scoped Bearer API keys (`SHA-256` hashed at rest) allowing AI assistants to search opportunities, inspect invoice status, draft `/pay/[slug]` links, and submit contract proposals—without ever signing or executing transactions.

---

## Supported Networks & Stablecoins

| Network | Chain ID | Whitelisted Assets |
| --- | --- | --- |
| **Ethereum** | `1` | `USDC`, `USDT`, `DAI` |
| **Arbitrum One** | `42161` | `USDC`, `USDT`, `DAI` |
| **BNB Smart Chain** | `56` | `USDC`, `USDT`, `DAI`, `IDRX` |
| **Base** *(default)* | `8453` | `USDC`, `USDT`, `DAI`, `IDRX` |
| **Polygon** | `137` | `USDC`, `USDT`, `DAI`, `IDRX` |

---

## Security & Safety Guardrails

- **Exact ERC-20 approvals only** — Never requests unlimited `MAX_UINT256` token allowances.
- **Quote & slippage bounds** — `45s` quote TTL, `2.0%` max price impact guard (routes exceeding cap or missing verifiable valuation are blocked), and tight slippage caps (`0.5%` same-peg / `1.0%` cross-currency).
- **Encrypted handover at rest** — `AES-256-GCM` encryption with versioned keyring rotation support (`HANDOVER_ENCRYPTION_KEYS`).
- **PostgreSQL Row-Level Security (RLS)** — Enforced database policies defined in `src/db/rls.sql` and applied via `npm run db:rls`.
- **Defense-in-depth HTTP & API controls** — Per-request CSP nonces and security headers in `src/middleware.ts`, Upstash Redis / Vercel KV distributed rate limiting, sanctions address screening, and URL safety scanning (Google Safe Browsing / VirusTotal).

---

## Tech Stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript
- **Styling:** Tailwind CSS v4, shadcn/ui (`new-york`), `lucide-react`, `next-themes`
- **Database:** Neon PostgreSQL + Drizzle ORM (with PostgreSQL RLS)
- **Auth & Wallets:** Privy (`@privy-io/react-auth`, `@privy-io/node`, `@privy-io/wagmi`), `wagmi`, `viem`
- **Cross-Chain Routing:** LI.FI SDK (`@lifi/sdk`)
- **Documents & Scraping:** `@react-pdf/renderer`, `cheerio`, `rss-parser`, `qrcode`
- **Testing:** Vitest

---

## Project Structure

```text
.
├── .github/workflows/
│   └── sync-opportunities.yml   # Scheduled 6-hour external job sync
├── public/
│   ├── brand/                   # Privy modal logos (light & dark)
│   └── skill.md                 # Public AI Agent API specification (served at /skill.md)
├── scripts/
│   ├── apply-rls.ts             # Applies & verifies PostgreSQL RLS policies
│   ├── setup-telegram-bot.ts    # Registers Telegram webhook, commands & Mini App
│   └── sync-opportunities.ts    # Scrapes, classifies & syncs external opportunities
├── src/
│   ├── app/                     # Next.js App Router pages & API route handlers
│   ├── components/              # UI primitives, providers, settings & feature dialogs
│   ├── config/                  # Supported chains, whitelisted tokens & cloud URL allowlist
│   ├── db/                      # Drizzle client, schema & RLS SQL definitions
│   ├── hooks/                   # Client hooks (payment execution, IDRX rates, shortcuts)
│   ├── lib/                     # Auth, crypto, LI.FI, verification, scrapers & security utils
│   └── middleware.ts            # Nonce-based CSP & route-aware security headers
└── tests/                       # Unit, API, RLS & security invariant tests
```

---

## Getting Started

### Prerequisites

- **Node.js 22** (pinned in `.nvmrc`)
- A **PostgreSQL** database (e.g. [Neon](https://neon.tech))
- A **[Privy](https://privy.io)** App ID and App Secret

### 1. Install dependencies

```bash
npm install
```

> `.npmrc` sets `legacy-peer-deps=true` to handle peer dependency ranges across Web3 packages.

### 2. Configure environment variables

Copy `.env.example` to `.env.local` and fill in your credentials:

```bash
cp .env.example .env.local
```

Key environment variables:

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Neon / PostgreSQL connection string |
| `DATABASE_URL_UNPOOLED` | Optional | Direct unpooled URL used by `npm run db:rls` (falls back to `DATABASE_URL`) |
| `NEXT_PUBLIC_PRIVY_APP_ID` | Yes | Privy application ID |
| `PRIVY_APP_SECRET` | Yes | Privy server-side verification secret |
| `HANDOVER_ENCRYPTION_KEY` | Yes | 32-byte hex key (`openssl rand -hex 32`) for `AES-256-GCM` handover encryption |
| `LIFI_INTEGRATOR_ID` | Recommended | Integrator identifier passed to LI.FI (`hira-workspace` by default) |
| `TREASURY_WALLET_ADDRESS` | Recommended | Fee recipient wallet for swap/bridge routes |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Recommended (prod) | Distributed rate limiting |
| `SAFE_BROWSING_API_KEY` or `VIRUSTOTAL_API_KEY` | Required (prod) | URL safety scanning for submitted links |
| `RPC_URL_1`, `RPC_URL_42161`, `RPC_URL_56`, `RPC_URL_8453`, `RPC_URL_137` | Recommended (prod) | Dedicated EVM RPC endpoints (supports comma-separated fallbacks) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_USERNAME` | Optional | Telegram notifications & Mini App webhook setup |

### 3. Push schema & apply RLS

```bash
npm run db:push
npm run db:rls
```

### 4. Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js dev server with Turbopack |
| `npm run build` | Build Next.js app and auto-sync Telegram webhook when `VERCEL_ENV=production` |
| `npm run start` | Start production server |
| `npm run lint` | Run ESLint across the repository |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run Vitest unit, API, and invariant test suite |
| `npm run db:push` | Push Drizzle schema to PostgreSQL |
| `npm run db:generate` | Generate Drizzle SQL migrations |
| `npm run db:rls` | Apply and verify PostgreSQL Row-Level Security policies |
| `npm run telegram:setup` | Manually register Telegram webhook, bot commands, and Mini App button |

---

## Deployment & Scheduled Jobs

- **Vercel:** Connect the repository and configure the production environment variables. During production builds (`VERCEL_ENV=production`), `npm run build` automatically runs `scripts/setup-telegram-bot.ts --production-only` when Telegram credentials are present.
- **External Opportunities Cron:** `.github/workflows/sync-opportunities.yml` runs every 6 hours (and supports manual `workflow_dispatch`). Add `DATABASE_URL` as a GitHub Actions repository secret to enable automated syncing.

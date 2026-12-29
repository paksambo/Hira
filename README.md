# Hira

A workspace for remote talent and hiring teams to find work, lock deliverables behind payment, and settle cross-border stablecoin invoices without custodying user funds.

Direct same-chain, same-token transfers carry a 0% platform fee. Swaps and cross-chain bridges routed through LI.FI carry a 0.3% integrator fee.

## What it does

- **Talent and Company modes:** One account covers both sides. Users sign in through Privy (wallet, Google, or email), get an embedded EVM wallet if they do not have one yet, and toggle between `TALENT` and `COMPANY` views.
- **Opportunities board:** Lists native bounties, contracts, freelance work, and remote roles alongside external jobs pulled from RemoteOK, Remotive, and WeWorkRemotely. Native postings support optional on-chain proof-of-funds checks.
- **Invoices and checkout (`/pay/[slug]`):** Supports single-payment (`FULL`) and sequential `MILESTONE` (2 to 5 steps) invoices with configurable expiry. Payers can settle directly on the same chain or bridge/swap from another supported network through LI.FI.
- **Payment-gated handover:** Deliverable links and notes are encrypted at rest with `AES-256-GCM` and limited to HTTPS links on allowlisted cloud hosts (`drive.google.com`, `dropbox.com`, `figma.com`, `github.com`, `notion.so`, `loom.com`, `vimeo.com`). They only decrypt after on-chain settlement is verified. Bounty entries also support watermarked previews and `SHA-256` content hashes.
- **Direct payouts and receipts:** Wallet-to-wallet stablecoin transfers live at `/send`, transaction history lives at `/transactions`, and PDF receipts are generated on demand at `/api/receipt/[attemptId]`.
- **Telegram bot and Mini App (`/tg`):** Users can link a Telegram account from settings to receive settlement updates and open the Mini App view.
- **Read-and-draft AI agent API (`/agent-spec`, `/skill.md`):** Scoped Bearer keys (`SHA-256` hashed in Postgres) let external assistants search opportunities, check invoice status, draft `/pay/[slug]` links, and submit contract proposals. Keys cannot sign or broadcast transactions.

## Networks and tokens

| Network | Chain ID | Whitelisted tokens |
| --- | --- | --- |
| Ethereum | `1` | `USDC`, `USDT`, `DAI` |
| Arbitrum One | `42161` | `USDC`, `USDT`, `DAI` |
| BNB Smart Chain | `56` | `USDC`, `USDT`, `DAI`, `IDRX` |
| Base (default) | `8453` | `USDC`, `USDT`, `DAI`, `IDRX` |
| Polygon | `137` | `USDC`, `USDT`, `DAI`, `IDRX` |

## Security notes

- ERC-20 approvals are always exact amounts. The app never asks for unlimited `MAX_UINT256` allowances.
- Quotes expire after 45 seconds. Routes over 2.0% price impact (or missing valuation data) are rejected, and slippage is capped at 0.5% for same-peg pairs and 1.0% across currencies.
- Handover secrets use `AES-256-GCM` with optional key rotation via `HANDOVER_ENCRYPTION_KEYS`.
- Database access is backed by PostgreSQL Row-Level Security policies in `src/db/rls.sql`, applied with `npm run db:rls`.
- `src/middleware.ts` attaches per-request CSP nonces and security headers. API endpoints use Upstash Redis / Vercel KV rate limiting, address sanctions screening, and URL checks via Google Safe Browsing or VirusTotal.

## Stack

- Next.js 15 (App Router), React 19, TypeScript
- Tailwind CSS v4, shadcn/ui, `lucide-react`, `next-themes`
- Neon PostgreSQL, Drizzle ORM
- Privy (`@privy-io/react-auth`, `@privy-io/node`, `@privy-io/wagmi`), `wagmi`, `viem`
- LI.FI SDK (`@lifi/sdk`)
- `@react-pdf/renderer`, `cheerio`, `rss-parser`, `qrcode`
- Vitest

## Project layout

```text
.
├── .github/workflows/
│   └── sync-opportunities.yml   # Cron job (every 6h) for external job feeds
├── public/
│   ├── brand/                   # Light/dark logos for the Privy modal
│   └── skill.md                 # Public agent API doc served at /skill.md
├── scripts/
│   ├── apply-rls.ts             # Applies and verifies Postgres RLS policies
│   ├── setup-telegram-bot.ts    # Registers webhook, bot commands, and Mini App
│   └── sync-opportunities.ts    # Scrapes and syncs external listings
├── src/
│   ├── app/                     # App Router pages and API route handlers
│   ├── components/              # UI primitives, providers, settings, public & feature dialogs
│   ├── config/                  # Chain list, token whitelist, cloud URL allowlist
│   ├── db/                      # Drizzle client, schema, and RLS SQL
│   ├── hooks/                   # Payment execution, IDRX rates, keyboard shortcuts
│   ├── lib/                     # Auth, encryption, LI.FI, verification, scrapers, security helpers
│   └── middleware.ts            # Per-request CSP nonce and security headers
└── tests/                       # Unit, API, RLS, and invariant tests
```

## Local setup

You will need Node.js 22 (see `.nvmrc`), a PostgreSQL database (such as Neon), and a Privy app ID + secret.

1. Install packages (`.npmrc` sets `legacy-peer-deps=true` for wallet SDK peer ranges):

```bash
npm install
```

2. Create `.env.local` from the template and fill in your keys:

```bash
cp .env.example .env.local
```

| Variable | Needed | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Required | Postgres connection string |
| `DATABASE_URL_UNPOOLED` | Optional | Direct URL for `npm run db:rls` (falls back to `DATABASE_URL`) |
| `NEXT_PUBLIC_PRIVY_APP_ID` | Required | Privy app ID |
| `PRIVY_APP_SECRET` | Required | Privy server secret |
| `HANDOVER_ENCRYPTION_KEY` | Required | 32-byte hex key (`openssl rand -hex 32`) |
| `LIFI_INTEGRATOR_ID` | Recommended | Integrator ID sent to LI.FI (defaults to `hira-workspace`) |
| `TREASURY_WALLET_ADDRESS` | Recommended | Fee recipient address for swap/bridge routes |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Recommended in prod | Distributed rate limiting |
| `SAFE_BROWSING_API_KEY` or `VIRUSTOTAL_API_KEY` | Required in prod | URL safety scanning on submitted links |
| `RPC_URL_1`, `RPC_URL_42161`, `RPC_URL_56`, `RPC_URL_8453`, `RPC_URL_137` | Recommended in prod | Dedicated EVM RPC URLs (comma-separated fallbacks supported) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_USERNAME` | Optional | Telegram alerts and Mini App webhook |

3. Push the schema and apply RLS policies:

```bash
npm run db:push
npm run db:rls
```

4. Start the dev server:

```bash
npm run dev
```

The app runs on `http://localhost:3000`.

## Scripts

| Command | What it runs |
| --- | --- |
| `npm run dev` | Next.js dev server with Turbopack |
| `npm run build` | Production build + Telegram webhook sync when `VERCEL_ENV=production` |
| `npm run start` | Start built app |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest suite |
| `npm run db:push` | Push Drizzle schema to Postgres |
| `npm run db:generate` | Generate Drizzle migrations |
| `npm run db:rls` | Apply and check Postgres RLS policies |
| `npm run telegram:setup` | Manually configure the Telegram webhook, commands, and menu button |

## Deployment

- **Vercel:** Add your production environment variables and deploy. When `VERCEL_ENV=production`, `npm run build` automatically runs `scripts/setup-telegram-bot.ts --production-only` if Telegram credentials are set.
- **External job sync:** `.github/workflows/sync-opportunities.yml` runs every 6 hours (and can be triggered manually). Add `DATABASE_URL` to your repository's GitHub Actions secrets to enable it.

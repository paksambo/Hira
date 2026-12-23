# Technical Plan: Hira — Global Remote Talent & Freelance Workspace (v0.1)

## 1. Tech Stack & Dependencies (Near-Zero Burn)
- **App & Hosting**: Next.js 15 (App Router), TypeScript (`strict: true`), Tailwind CSS, shadcn/ui -> **Vercel (Free)**.
- **Auth & Wallet Abstraction**: **Privy** (1 halaman `/auth`: EVM Wallet + Google/Email Embedded Non-Custodial Wallet) + **Wagmi v2 + Viem**.
- **Cross-Chain Swap/Bridge Engine**: **LI.FI API / `@lifi/sdk`** -> 5 EVM chains (`1`, `42161`, `56`, `8453`, `137`), `fee: 0.003` (0.3% on-chain).
- **Database**: **Neon PostgreSQL (Free)** + **Drizzle ORM**.
- **Validation & Money Math**: `zod` + native `BigInt` & `viem` (`parseUnits`/`formatUnits`). Zero `Number` untuk nominal.
- **Security Checks**:
  - **Sanctions**: On-chain read **Chainalysis Sanctions Oracle** via Viem (gratis).
  - **Proof of Funds**: On-chain read ERC-20 `balanceOf` via Viem (gratis, read-only).
  - **URL Safety**: Domain Allowlist (`drive.google.com`, `dropbox.com`, `figma.com`, `github.com`, `notion.so`, `loom.com`, `vimeo.com`) + **Google Safe Browsing API / VirusTotal API (free tier)**.
  - **Auto-Watermark Preview**: Client-side **HTML5 Canvas** (stempel diagonal `HIRA PREVIEW • UNPAID` sebelum upload preview ringan < 1 MB ke Vercel Blob free / Cloudflare R2 free).
- **Handover Encryption & Hashing**: Node `crypto` **AES-256-GCM** (`HANDOVER_ENCRYPTION_KEY`) + `SHA-256` untuk Proof-of-Authorship & API Key hashing.
- **PDF Receipt & Comms**: `@react-pdf/renderer` (on-demand), **Telegram Bot API** webhook, & **Resend** (email opsional).
- **External Opportunity Ingestion**: **GitHub Actions Cron** (tiap 6 jam, gratis) -> `scripts/sync-opportunities.ts` (`rss-parser`, `fetch`, `cheerio`).
- **Connect Your Agent**: Static `public/skill.md` + Bearer token `hira_sk_...` di `/api/agent/*`.

## 2. Data Model (Neon PostgreSQL / Drizzle)
- **`users`**: `id`, `privy_user_id` (unique), `wallet_address` (lowercase, indexed), `display_name`, `default_mode` (`TALENT` | `COMPANY`), `onboarding_completed` (BOOLEAN default `false`), `default_payout_chain_id`, `default_payout_token`, `email`, `telegram_handle`, `telegram_chat_id`, `telegram_link_token`, `created_at`
- **`invoices`**: `id`, `slug` (unique `nanoid(21)`), `creator_id` (FK), `opportunity_id` (FK nullable), `mode` (`INVOICE` | `DIRECT_SEND`), `payment_type` (`FULL` | `MILESTONE`), `title`, `description`, `recipient_address`, `target_chain_id`, `target_token_address`, `target_token_symbol`, `target_token_decimals`, `total_amount_units` (TEXT BigInt), `status` (`DRAFT` | `AWAITING_PAYMENT` | `IN_PROGRESS` | `COMPLETED` | `EXPIRED` | `CANCELLED`), `expires_at` (default +7d), `created_at`
- **`milestones`**: `id`, `invoice_id` (FK), `sequence_order` (INT 1..5), `title`, `amount_units` (TEXT BigInt), `status` (`LOCKED` | `AWAITING_PAYMENT` | `PROCESSING` | `COMPLETED` | `FAILED` | `REFUNDED`), `handover_ciphertext`, `handover_iv`, `handover_auth_tag`, `unlocked_at`
- **`payment_attempts`**: `id`, `milestone_id` (FK), `sender_address`, `source_chain_id`, `source_token_address`, `source_amount_units` (TEXT BigInt), `min_amount_out_units` (TEXT BigInt), `platform_fee_bps` (INT = 30), `lifi_tool`, `source_tx_hash` (unique), `dest_tx_hash`, `status` (`SUBMITTED` | `BRIDGING` | `COMPLETED` | `FAILED` | `REFUNDED`), `failure_reason`, `created_at`, `updated_at`
- **`opportunities`**: `id`, `origin` (`EXTERNAL` | `NATIVE`), `creator_id` (FK nullable — untuk Native), `source_name`, `external_id`, `source_url` (nullable/unique untuk External), `title`, `company_name`, `description`, `category` (`TECH` | `NON_TECH`), `job_type` (`BOUNTY` | `CONTRACT` | `FREELANCE` | `REMOTE`), `tags` (TEXT[]), `compensation_text`, `budget_units` (TEXT BigInt nullable — untuk Native), `funds_verified` (BOOLEAN default `false`), `deadline_at`, `published_at`, `status` (`ACTIVE` | `CLOSED` | `ARCHIVED`), `scraped_at`
- **`submissions`** *(Native Bounty)*: `id`, `opportunity_id` (FK), `talent_id` (FK users), `preview_url`, `preview_summary`, `master_ciphertext`, `master_iv`, `master_auth_tag`, `proof_sha256` (TEXT — hash preview + timestamp + wallet), `status` (`SUBMITTED` | `WINNER_SELECTED` | `PAID` | `REJECTED`), `invoice_id` (FK nullable), `created_at`
- **`proposals`** *(Native Contract/Vendor)*: `id`, `opportunity_id` (FK), `talent_id` (FK users), `pitch`, `portfolio_url`, `proposed_budget_units` (TEXT BigInt), `status` (`PENDING` | `HIRED` | `REJECTED`), `invoice_id` (FK nullable), `created_at`
- **`agent_api_keys`**: `id`, `user_id` (FK), `name`, `key_prefix` (`hira_sk_...`), `key_hash` (SHA-256 unique), `scopes` (TEXT[] default `['opportunities:read','invoices:read','invoices:write','proposals:write']`), `last_used_at`, `revoked_at`, `created_at`

## 3. API & Contracts
- **Auth & Profile**:
  - `GET /api/me` & `POST /api/onboarding` — Cek `onboarding_completed`, simpan profil awal, kembalikan target redirect (`/dashboard` vs `/onboarding`).
- **Invoices, Quote & Settlement**:
  - `POST /api/invoices` & `GET /api/invoices/[slug]` — Validasi whitelist, URL safety scan pada handover, AES-256-GCM encrypt/decrypt (decrypt hanya jika `COMPLETED`).
  - `POST /api/quote` — Sanctions (`403`) -> Milestone lock/expiry (`409`) -> LI.FI (`fee=0.003`, slippage cap) -> Liquidity Gate (`422` jika `NO_ROUTE` atau `priceImpact > 2%`) -> return quote `expiresAt` (+45s).
  - `POST /api/payments/track`, `GET /api/payments/[attemptId]/status` (idempotent `WHERE status != 'COMPLETED'`, auto-unlock handover + `seq + 1` + update reputation/submission status), & `GET /api/receipt/[attemptId]`.
- **Opportunities, Native Bounty & Contract**:
  - `GET /api/opportunities` — Gabungkan External & Native `ACTIVE` (filter `category`, `jobType`, `origin`, `q`) + sertakan hirer reputation (`paidCount / totalBounties`).
  - `POST /api/opportunities` (Auth, Company Mode) — Buat Native `BOUNTY` atau `CONTRACT`; opsional verifikasi on-chain `balanceOf` -> set `funds_verified = true`.
  - `POST /api/opportunities/[id]/submissions` (Bounty) — Validasi URL allowlist + Safe Browsing scan, encrypt master link, simpan `proof_sha256`.
  - `POST /api/opportunities/[id]/select-winner` — Buat Invoice `/pay/[slug]` otomatis ke wallet pemenang (memindahkan encrypted master link ke milestone handover) -> return `{ paymentUrl }`.
  - `POST /api/opportunities/[id]/proposals` & `POST /api/opportunities/[id]/hire` (Contract) — Terima proposal -> buat Invoice Milestone + buka kontak langsung kedua pihak.
- **Connect Your Agent & Telegram**:
  - `POST /api/settings/agent-keys` & `DELETE /api/settings/agent-keys/[id]` — Generate (tampilkan plain key 1x) & revoke API key.
  - `GET /api/agent/opportunities`, `GET /api/agent/invoices`, `POST /api/agent/invoices`, `POST /api/agent/proposals` — Auth via `Authorization: Bearer hira_sk_...` (Read & Draft Only).
  - `POST /api/webhooks/telegram` — Bind `telegram_chat_id` via `/start <token>`.

## 4. File Map
- `public/skill.md` — Agent Skill resmi Hira untuk diunduh/dibaca AI Agent user.
- `src/config/chains.ts`, `tokens.ts`, `allowlist.ts` (cloud domain allowlist).
- `src/db/schema.ts`, `src/db/index.ts`.
- `src/lib/money.ts`, `crypto.ts`, `sanctions.ts`, `lifi.ts`, `url-safety.ts`, `proof-of-funds.ts`, `watermark.ts` (client Canvas), `agent-auth.ts`, `telegram.ts`, `pdf-receipt.tsx`.
- `src/lib/scrapers/{types,classifier}.ts`, `src/lib/scrapers/sources/*.ts`, `scripts/sync-opportunities.ts`, `.github/workflows/sync-opportunities.yml`.
- `src/app/auth/page.tsx`, `src/app/onboarding/page.tsx`.
- `src/app/(workspace)/layout.tsx` (Unified Sidebar `240px` + `Talent | Company` Switcher).
- `src/app/(workspace)/dashboard/page.tsx` (Dual Bento Grid), `invoices/page.tsx`, `invoices/new/page.tsx`, `send/page.tsx`, `transactions/page.tsx`, `settings/page.tsx` (+ Connect Your Agent & Telegram).
- `src/app/opportunities/page.tsx` (Asymmetric Bento Feed), `opportunities/new/page.tsx`, `opportunities/[id]/page.tsx`.
- `src/app/pay/[slug]/page.tsx` (Distraction-Free Checkout `520px`).
- `src/app/api/**` (route handlers sesuai kontrak di atas).

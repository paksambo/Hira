# Tasks: Hira — Global Remote Talent & Freelance Workspace (v0.1)

Eksekusi berurutan per fase. Setiap task memiliki target file jelas & kriteria selesai (*done criterion*).

## Phase 1: Setup & Scaffolding
- [x] **T-01** | `package.json`, `tsconfig.json`, `.env.example`, `src/app/globals.css` | Init Next.js 15 (App Router, `strict: true`), Tailwind CSS, shadcn/ui, pasang token CSS dari `hira-tokens.css` & dependensi (`@privy-io/react-auth`, `wagmi`, `viem`, `@lifi/sdk`, `drizzle-orm`, `@neondatabase/serverless`, `zod`, `nanoid`, `@react-pdf/renderer`, `rss-parser`, `cheerio`). *Done*: `tsc --noEmit` & `npm run build` lulus.
- [x] **T-02** | `src/config/chains.ts`, `tokens.ts`, `allowlist.ts` | Whitelist 5 chain EVM (`1`, `42161`, `56`, `8453`, `137`), contract address resmi (`USDT`, `USDC`, `DAI`, `IDRX`), & Cloud Domain Allowlist (`drive.google.com`, `dropbox.com`, `figma.com`, `github.com`, `notion.so`, `loom.com`, `vimeo.com`). *Done*: Unit test tolak token & domain di luar whitelist.
- [x] **T-03** | `src/db/schema.ts`, `src/db/index.ts`, `drizzle.config.ts` | Schema Drizzle lengkap: `users`, `invoices`, `milestones`, `payment_attempts`, `opportunities`, `submissions`, `proposals`, `agent_api_keys` (kolom nominal `TEXT` BigInt). *Done*: `drizzle-kit push` sukses ke Neon DB.
- [x] **T-04** | `src/app/providers.tsx`, `src/app/auth/page.tsx`, `src/app/onboarding/page.tsx`, `src/app/api/me/route.ts`, `src/app/api/onboarding/route.ts` | Setup Privy + Wagmi/Viem; 1 halaman `/auth` (Wallet EVM + Google/Email) dengan Smart Auto-Routing (`onboarding_completed = true -> /dashboard`, `false -> /onboarding`). *Done*: User baru diarahkan ke `/onboarding`; login kedua langsung ke `/dashboard`.

## Phase 2: Foundational Infrastructure
- [x] **T-05** | `src/lib/money.ts` | Utilitas aritmetika `BigInt` (`parseTokenAmount`, `formatTokenAmount`, `sumMilestoneUnits`, `applyFeeBps`). *Done*: 100% unit test lulus untuk 6 & 18 decimals tanpa `Number`.
- [x] **T-06** | `src/lib/crypto.ts` | `AES-256-GCM` (`encryptHandover`/`decryptHandover`) + `sha256Hex` (untuk Proof-of-Authorship & hashing API Key). *Done*: Round-trip test lulus & gagal jika auth tag diubah.
- [x] **T-07** | `src/lib/sanctions.ts`, `src/lib/proof-of-funds.ts`, `src/lib/url-safety.ts` | Chainalysis Sanctions Oracle check, read-only ERC-20 `balanceOf` Proof-of-Funds, & URL validator (Domain Allowlist + Safe Browsing/VirusTotal API). *Done*: Unit test blokir alamat sanksi & URL berbahaya/non-allowlist.
- [x] **T-08** | `src/lib/lifi.ts` | Wrapper LI.FI (`fee: 0.003`, slippage cap `0.5%`/`1.0%`, exact-output `toAmount` + fallback, Liquidity Gate `> 2%` -> `HIGH_PRICE_IMPACT`, & status poller). *Done*: Mock test `NO_ROUTE`, `HIGH_PRICE_IMPACT`, same-chain, & cross-chain lulus.
- [x] **T-09** | `src/lib/telegram.ts`, `src/app/api/webhooks/telegram/route.ts` | Helper Telegram Bot + webhook `/start <token>` dengan verifikasi secret header. *Done*: `/start <token>` berhasil simpan `telegram_chat_id`.

## Phase 3A: Unified App Shell, Bento Dashboard & Invoicing
- [x] **T-10** | `src/app/(workspace)/layout.tsx`, `src/app/(workspace)/dashboard/page.tsx` | Unified Sidebar `240px` + Switcher (`Talent` | `Company`) + 12-col **Bento Dashboard** adaptif (zero "Web3/crypto" UI labels). *Done*: Switch mode mengubah menu sidebar & 4 kartu Bento secara instan, responsif desktop & mobile.
- [x] **T-11** | `src/app/api/invoices/route.ts`, `src/app/api/invoices/[slug]/route.ts` | Buat invoice (`FULL`/`MILESTONE` 1–5 termin urut, scan URL handover, encrypt AES-256-GCM) & sanitasi publik (decrypt handover HANYA jika `COMPLETED`). *Done*: Ciphertext & URL handover tidak pernah bocor sebelum lunas.
- [x] **T-12** | `src/app/(workspace)/invoices/page.tsx`, `src/app/(workspace)/invoices/new/page.tsx` | Manajemen invoice (`Created by Me` vs `Payables`) + 2-col Invoice Builder dengan Live Preview `/pay/[slug]` & panel Link-Gated Handover. *Done*: Penerima dapat buat invoice Full/Milestone & salin link pembayaran.

## Phase 3B: Quote, Checkout, Direct Send & PDF Receipt
- [x] **T-13** | `src/app/api/quote/route.ts` | Guardrail berurutan: sanctions (`403`) -> milestone lock/expiry (`409`) -> LI.FI quote + Liquidity Gate (`422`) -> return quote dengan `expiresAt` (+45s). *Done*: Semua kode error & happy path lolos test API.
- [x] **T-14** | `src/app/api/payments/track/route.ts`, `src/app/api/payments/[attemptId]/status/route.ts` | Tracking `source_tx_hash` idempotent + poller status dengan DB transaction (`WHERE status != 'COMPLETED'`) -> unlock handover, buka termin `seq + 1`, update status submission Bounty, & kirim notif Telegram. *Done*: 2x call paralel tidak duplikasi status/notif.
- [x] **T-15** | `src/app/pay/[slug]/page.tsx`, `src/app/(workspace)/send/page.tsx` | Distraction-free Checkout (`520px`, tanpa sidebar, exact approval, timer 45s, milestone stepper, handover unlock, disclaimer non-custodial) + halaman Direct Send. *Done*: Tombol Pay nonaktif otomatis saat timer habis atau `priceImpact > 2%`.
- [x] **T-16** | `src/lib/pdf-receipt.tsx`, `src/app/api/receipt/[attemptId]/route.ts`, `src/app/(workspace)/transactions/page.tsx` | PDF Receipt on-demand (monochrome `hira` logo, `JetBrains Mono`) + tabel audit trail transaksi. *Done*: PDF terunduh rapi untuk transaksi `COMPLETED`.

## Phase 3C: Opportunities Hub (External + Native Bounty & Contract)
- [x] **T-17** | `src/lib/scrapers/{types,classifier}.ts`, `src/lib/scrapers/sources/*.ts`, `scripts/sync-opportunities.ts`, `.github/workflows/sync-opportunities.yml` | Adapter RSS/API/Cheerio publik (2–3 sumber), rule-based `TECH`/`NON_TECH` classifier, upsert dedup, auto-archive > 30d, & GitHub Actions Cron 6 jam. *Done*: Run 2x berturut-turut menghasilkan 0 duplikat di Neon.
- [x] **T-18** | `src/app/api/opportunities/route.ts`, `src/app/api/opportunities/[id]/submissions/route.ts`, `select-winner/route.ts`, `proposals/route.ts`, `hire/route.ts` | API gabungan External + Native (`BOUNTY`/`CONTRACT`), Proof-of-Funds check, Dual-Layer Submission (`proof_sha256` + URL safety + encrypted master), `Select Winner -> Auto-Invoice`, & Contract `Hire -> Milestone Invoice`. *Done*: End-to-end flow Bounty & Contract lolos integration test.
- [x] **T-19** | `src/lib/watermark.ts`, `src/app/opportunities/page.tsx`, `opportunities/new/page.tsx`, `opportunities/[id]/page.tsx` | Client HTML5 Canvas Auto-Watermark (`HIRA PREVIEW • UNPAID`), **Asymmetric Bento Feed** (`6-col` Bounty, `4-col` Freelance, dark contextual card tiap 6–8 item), form Post Job, & modal Submit Work / Send Proposal. *Done*: Drop gambar preview langsung menghasilkan gambar ber-watermark < 1 detik; nol label "Web3/crypto".

## Phase 3D: Connect Your Agent & Settings
- [x] **T-20** | `public/skill.md`, `src/lib/agent-auth.ts`, `src/app/api/settings/agent-keys/**`, `src/app/api/agent/**`, `src/app/(workspace)/settings/page.tsx` | Halaman Settings (default payout, Telegram link, & **Connect Your Agent**: generate/revoke `hira_sk_...` + tombol Download/Copy `SKILL.md`) + endpoint `/api/agent/*` (Read & Draft Only). *Done*: Request dengan Bearer key valid bisa baca opportunities & draft invoice; key revoked ditolak `401`.

## Phase 4: Verification & Mainnet Smoke Test
- [x] **T-21** | `tests/` | Suite unit & integration test penuh (money math, AES-256-GCM, sanctions, URL safety, milestone lock, idempotent settlement, agent auth, classifier). *Done*: 100% hijau & `npm run build` sukses.
- [ ] **T-22** | Mainnet L2 Smoke Test | Uji transaksi real $1–$5 di Arbitrum <-> Base/Polygon (Invoice, Milestone, Native Bounty Winner Pay, & Direct Send) + verifikasi fee 0.3%, handover unlock, PDF Receipt, & Telegram alert. *Done*: AC-01 s/d AC-07 terverifikasi dengan tx hash nyata.
- [ ] **T-23** | Vercel Production Deploy | Set seluruh env var Vercel & GitHub Secrets, cek zero secret leakage di client bundle, & aktifkan Cron. *Done*: Live di produksi & sync pertama sukses.

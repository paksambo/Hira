# HANDOFF.md — Hira Session Continuity Log

Living state file for seamless handoff across AI models, providers, and sessions (Antigravity, Gemini CLI, Claude Code, Cursor, Codex).

## 1. Current State Snapshot
- **Project**: **Hira** (*Hi-ra*) — Global Remote Talent & Freelance Workspace (v0.1)
- **Current Phase**: `Phase 4 In Progress (T-21 Complete -> Awaiting Credentials/Wallet for T-22 & T-23)`
- **Next Task**: **`T-22`** (Mainnet L2 Smoke Test — Arbitrum <-> Base/Polygon $1–$5 real tx verification)
- **Last Updated**: `2026-12-23`
- **Active Blockers**:
  - **T-22 (Mainnet L2 Smoke Test)**: Requires syncing `TREASURY_WALLET_ADDRESS`, `TELEGRAM_BOT_TOKEN`, `SAFE_BROWSING_API_KEY`/`VIRUSTOTAL_API_KEY`, and dedicated `RPC_URL_1`/`RPC_URL_42161`/`RPC_URL_56`/`RPC_URL_8453`/`RPC_URL_137` to Vercel (`prj_1zlMVx3HaGkhMZHtsE9nWLqd5x1E`), redeploying post-audit fixes, and a funded Arbitrum/Base/Polygon wallet ($1–$5 stablecoins + gas) for real on-chain signing. (Schema additions `users.telegram_link_token_expires_at` & `opportunities.funds_verified_at` are already pushed to Neon.)
  - **T-23 (Vercel Production Deploy — Remaining Env Vars & Redeploy)**: `.env.local` now has all 11 core keys (`DATABASE_URL`, Privy, `LIFI_INTEGRATOR_ID`, `TREASURY_WALLET_ADDRESS`, `HANDOVER_ENCRYPTION_KEY`, Telegram, URL Safety, Resend) while `RPC_URL_*` are still unset; Vercel currently has `DATABASE_URL`, Privy, `LIFI_INTEGRATOR_ID`, `HANDOVER_ENCRYPTION_KEY`, and `TELEGRAM_WEBHOOK_SECRET`, and still needs `SAFE_BROWSING_API_KEY`/`VIRUSTOTAL_API_KEY`, `TREASURY_WALLET_ADDRESS`, `TELEGRAM_BOT_TOKEN`, `RPC_URL_*`, and a production redeploy before marking `T-23` `[x]`.
  - **Privacy Cookie Verification Gap (`01-Audit.md` §4.4 / P3)**: Verify `Secure`/`HttpOnly`/`SameSite` attributes on client-set `privy-token` cookies via Playwright/DevTools during an active Privy login session on `T-22`/`T-23`.

## 2. Locked Decisions (Do Not Re-Debate)
- **Positioning & Copy**: Global Remote Talent & Freelance Workspace. **Zero "Web3" or "crypto" labels** in user-facing UI, nav, hero, or checkout. Exact tickers (`USDC`, `USDT`, `DAI`, `IDRX`) appear only inside asset selectors & transaction breakdowns.
- **Brand & Visuals**: Concept B (`hi` Talent Spark, 100% vector SVG), Obsidian `#09090B` + Hira Emerald `#059669` + Off-White `#FAFAFA`, `Plus Jakarta Sans` + `Inter` + `JetBrains Mono` (`tabular-nums`).
- **Auth & Shell**: Single `/auth` page (Privy EVM + Google/Email) -> auto-route `onboarding_completed = true -> /dashboard`, `false -> /onboarding`. Fixed `240px` left sidebar + `Talent | Company` mode switcher + 12-col Bento `/dashboard`.
- **Opportunities (`/opportunities`)**: Asymmetric Bento Feed (`6-col` Bounty, `4-col` Contract/Freelance, `#09090B` contextual action cards every 6–8 items) combining External (RSS/API/Cheerio cron) + Native (`Bounty` with Proof-of-Funds & payout reputation; `Contract/Vendor` with proposals -> Hire & Milestone Invoice). Zero internal chat in v0.1.
- **Trust & Security**: 100% Non-Custodial, `BigInt` only, exact ERC-20 approval, Chainalysis Sanctions Oracle, `0.3%` LI.FI fee, `> 2%` price impact block, 45s quote timer, sequential 2–5 Milestones, client-side Canvas auto-watermark (`HIRA PREVIEW • UNPAID`), `SHA-256` Proof-of-Authorship, Cloud Domain Allowlist + Safe Browsing/VirusTotal scan, AES-256-GCM Link-Gated Handover.
- **Connect Your Agent**: `public/skill.md` + `SHA-256`-hashed `hira_sk_...` API keys at `/api/agent/*` (**Read & Draft Only**, zero autonomous fund movement).

## 3. Environment & Credentials Checklist (Store in `.env.local` / Vercel — NEVER Commit)
- [x] `DATABASE_URL` (Neon PostgreSQL — `.env.local` + Vercel `prj_1zlMVx3HaGkhMZHtsE9nWLqd5x1E` + GitHub Actions)
- [x] `NEXT_PUBLIC_PRIVY_APP_ID` & `PRIVY_APP_SECRET` (`.env.local` + Vercel)
- [ ] `LIFI_INTEGRATOR_ID` & `TREASURY_WALLET_ADDRESS` (`LIFI_INTEGRATOR_ID` in `.env.local` + Vercel; `TREASURY_WALLET_ADDRESS` in `.env.local`, pending Vercel sync)
- [x] `HANDOVER_ENCRYPTION_KEY` (32-byte hex for AES-256-GCM — `.env.local` + Vercel)
- [ ] `TELEGRAM_BOT_TOKEN` & `TELEGRAM_WEBHOOK_SECRET` (`TELEGRAM_WEBHOOK_SECRET` in `.env.local` + Vercel; `TELEGRAM_BOT_TOKEN` in `.env.local`, pending Vercel sync)
- [ ] `SAFE_BROWSING_API_KEY` (or `VIRUSTOTAL_API_KEY`) (both set in `.env.local`; pending Vercel sync — production `verifySafeUrl` now fails closed `503` without at least one key)
- [ ] `RPC_URL_1`, `RPC_URL_42161`, `RPC_URL_56`, `RPC_URL_8453`, `RPC_URL_137` (dedicated EVM RPC URLs — pending `.env.local` & Vercel)
- [x] `RESEND_API_KEY` (optional email notifications — set in `.env.local`, pending Vercel sync if needed)

## 4. Handoff Protocol (Mandatory for All AI Agents)
- **On Session Start**:
  1. Read `./HANDOFF.md` (this file) first.
  2. Read `./AGENTS.md` and the active task in `./TASKS.md`.
  3. Resume directly from `Next Task` without re-asking settled decisions.
- **On Session End / Before Switching Provider**:
  1. Update `Current Phase`, `Next Task`, `Last Updated`, and `Active Blockers` above.
  2. Prepend a concise entry to `## 5. Session Log` below (newest first).

## 5. Session Log (Newest First)
### 2026-12-23 — Security Audit P3 Fixes Complete (`01-sec-fix.md`) & Neon Schema Synced
- **Completed**:
  - **OFF-05 (`submissions`, `proposals`, `agent/proposals`, `opportunities/[id]/page.tsx`)**: Enforced `deadlineAt` (`409`) on bounty submissions and contract proposals (both web & agent endpoints) and surfaced passed-deadline state in the UI.
  - **OFF-06 (`payments/[attemptId]/status`, `receipt/[attemptId]`, `invoices/[slug]`, `pay/[slug]/page.tsx`)**: Stripped `creatorId`/`opportunityId` from `status` invoice responses, added optional `?slug=` binding (`404` on mismatch), and added `X-Robots-Tag: noindex, nofollow` + `Referrer-Policy: no-referrer` headers on bearer checkout/receipt/status routes.
  - **ON-04 (`src/lib/rpc.ts`, `.env.example`, `src/db/schema.ts`, `opportunities/route.ts`, `opportunities/[id]/verify-funds/route.ts`, `opportunities/[id]/page.tsx`)**: Added comma-separated fallback RPC support + `hasDedicatedRpc()` helper, documented `RPC_URL_1`/`42161`/`56`/`8453`/`137` in `.env.example`, added `opportunities.fundsVerifiedAt`, created `POST /api/opportunities/[id]/verify-funds` (creator-only re-verification), and wired timestamp + `Verify Funds` / `Re-verify Funds` button on `/opportunities/[id]`.
  - **OUT-04 (`src/db/schema.ts`, `src/lib/telegram.ts`, `settings/telegram/route.ts`, `scripts/sync-opportunities.ts`)**: Added `users.telegramLinkTokenExpiresAt` (15-min TTL) with expiry enforcement/cleanup in `linkTelegramChatByToken`, and converted `syncOpportunities` inserts/updates into chunked batch operations (`50` rows per batch).
  - **Infra & Supply-Chain (`package.json`, `.npmrc`, `01-sec-fix.md`)**: Migrated `"lint"` from `next lint` to `eslint .`, aligned `drizzle-kit` to `^0.31.11` (latest stable; `esbuild@0.18.20` remains dev-only transitive inside `0.31.11`), verified `legacy-peer-deps=true` in `.npmrc` is still required due to `@privy-io/node@0.43.0` vs `@solana/kit@8.7.0`, checked live `/auth` headers (`Set-Cookie` absent on SSR), and documented all P3 fixes + cookie verification gap in `./01-sec-fix.md`.
  - **Neon Schema Sync**: Executed `npx.cmd drizzle-kit push --force` cleanly against Neon `fancy-leaf-78201686` (`users.telegram_link_token_expires_at` and `opportunities.funds_verified_at` applied).
- **Verification**: `npx.cmd next typegen` (exit 0), `npx.cmd tsc --noEmit` (exit 0), `npm.cmd run lint` (`eslint .`, 0 errors, 0 warnings), and `npm.cmd test` (`vitest run`: 17/17 files, 109/109 tests passing) all passed after final code edits. Local `npm.cmd run build` stalled at `Creating an optimized production build ...` on Windows `Node v26.15.0` (consistent with `01-Audit.md` §5.1).
- **Next Step**: Commit & push audit fixes, sync remaining env vars (`SAFE_BROWSING_API_KEY`/`VIRUSTOTAL_API_KEY`, `TREASURY_WALLET_ADDRESS`, `TELEGRAM_BOT_TOKEN`, dedicated `RPC_URL_*`) to Vercel `prj_1zlMVx3HaGkhMZHtsE9nWLqd5x1E`, redeploy, inspect authenticated cookie attributes via Playwright/DevTools, and execute **`T-22`** + **`T-23`**.
- **Blockers**: Remaining Vercel env vars (`SAFE_BROWSING_API_KEY`/`VIRUSTOTAL_API_KEY`, `TREASURY_WALLET_ADDRESS`, `TELEGRAM_BOT_TOKEN`, `RPC_URL_*`), funded L2 wallet for `T-22`, and Playwright/DevTools verification of authenticated `privy-token` cookie attributes.

### 2026-12-23 — Security Audit P2 Fixes Complete (`01-sec-fix.md`)
- **Completed**:
  - **OFF-02 (`src/app/api/opportunities/[id]/select-winner/route.ts`, `src/app/api/opportunities/[id]/hire/route.ts`)**: Added atomic `ACTIVE` claim (`where(and(eq(id), eq(status, "ACTIVE"))).returning()`) with rollback compensation on batch failure plus `SUBMITTED`/`PENDING` transition guards to prevent TOCTOU double-winner / double-hire.
  - **OFF-04 (`src/lib/auth.ts`)**: Added `assertSameOriginForCookieMutation(request)` inside `verifyPrivyRequest` to enforce `Sec-Fetch-Site` and `Origin`/`Referer` host verification (`403`) on state-changing requests authenticated via the `privy-token` cookie without `Authorization: Bearer`.
  - **OUT-01, OUT-02, OUT-03 (`src/lib/rate-limit.ts`, `/api/quote`, `/api/payments/track`, `/api/opportunities`, `/api/webhooks/telegram`, `/api/agent/*`, `src/lib/scrapers/*`, `public/skill.md`)**: Implemented bounded in-memory rate limiting (`429` + `Retry-After`) on public, quote, track, webhook, and agent routes; replaced hardcoded `6` decimals in `POST /api/agent/proposals` with dynamic `resolveTargetToken` (`chainId`/`tokenSymbol`); enforced `normalizeSafeHttpUrl` (`new URL()`, HTTPS, no credentials, no local/private hosts) across RemoteOK/Remotive/WeWorkRemotely scrapers; added untrusted external data boundary warnings in `public/skill.md` and `GET /api/agent/opportunities`.
  - **INF-02, PRV-01, Deps & QA (`.github/workflows/sync-opportunities.yml`, `.nvmrc`, `package.json`, `src/app/providers.tsx`, `tests/*`)**: Pinned GitHub Actions (`actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683`, `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020`) with `permissions: contents: read`; added `.nvmrc` (`22`); upgraded `drizzle-orm` to `0.45.4`; deferred `PrivyProvider` + `WagmiProvider` mounting off landing page `/` (`pathname !== "/"`) to stop pre-consent `analytics_events` telemetry on `/`; added parallel TOCTOU, CSRF, rate-limit `429`, non-6-decimal proposal, scraper SSRF, and non-completion settlement tests; documented all P2 fixes in `./01-sec-fix.md`.
- **Verification**: `npx.cmd tsc --noEmit` (exit 0), `npm.cmd run lint` (`eslint .`: 0 errors, 1 pre-existing warning in `src/app/pay/[slug]/page.tsx:498`), and `npm.cmd test` (`vitest run`: 17/17 files, 109/109 tests passing) all passed after final edit. Local `npm.cmd run build` timed out >120s on Windows `Node v26.15.0` (consistent with `01-Audit.md`; verify build on Node 22 / Vercel).
- **Next Step**: Sync remaining env vars (`SAFE_BROWSING_API_KEY`/`VIRUSTOTAL_API_KEY`, `TREASURY_WALLET_ADDRESS`, `TELEGRAM_BOT_TOKEN`, dedicated `RPC_URL_*`) to Vercel `prj_1zlMVx3HaGkhMZHtsE9nWLqd5x1E`, run `npx drizzle-kit push` if schema changes are pending, commit/redeploy production, and execute **`T-22`** + **`T-23`**.
- **Blockers**: Remaining `.env` keys (Privy, `HANDOVER_ENCRYPTION_KEY`, `TREASURY_WALLET_ADDRESS`, Telegram, URL safety) and funded L2 wallet needed for **`T-22`**.

### 2026-12-23 — Security Audit P0 Fixes Complete (ON-01 & OFF-01)
- **Completed**:
  - **ON-01 (`src/lib/lifi.ts`, `src/lib/payment-verification.ts`, `src/app/api/payments/[attemptId]/status/route.ts`)**: Enforced full `sending`/`receiving` verification (chain, token address, recipient address, and `BigInt(receiving.amount) >= BigInt(milestone.amountUnits)`) plus on-chain Viem `getTransactionReceipt` ERC-20 `Transfer` log verification (`verifySettlementOutcome`) before transitioning to `COMPLETED` or decrypting `handover`.
  - **OFF-01 (`src/lib/payment-verification.ts`, `src/app/api/payments/track/route.ts`, `src/app/api/payments/[attemptId]/status/route.ts`, `src/app/api/quote/route.ts`, `src/app/pay/[slug]/page.tsx`, `src/app/(workspace)/send/page.tsx`)**: Added on-chain source tx verification (`verifySourceTransactionOnChain`) before setting `PROCESSING`, separated `NOT_FOUND` from `SUBMITTED` in `getTransferStatus`, added `NOT_FOUND_GRACE_MS` (2m) & `STALE_PROCESSING_TTL_MS` (15m) auto-recovery back to `AWAITING_PAYMENT` (plus `FAILED`/`REFUNDED` milestone recovery), and waited for source tx receipt in `/pay/[slug]` and `/send` before tracking.
  - **Regression Tests & Cleanup**: Added `tests/payment-verification.test.ts` and expanded `tests/{payments-api,lifi,quote-api}.test.ts`; fixed TS/lint issues (`src/app/opportunities/[id]/page.tsx` `Button` variant, `src/app/pay/[slug]/page.tsx` hook deps, `tests/{agent-api,receipt-api}.test.ts` `telegramLinkTokenExpiresAt` fixture); documented P0 fixes in `./01-sec-fix.md`.
- **Verification**: `npx.cmd next typegen`, `npx.cmd tsc --noEmit` (exit 0), `npm.cmd run lint` (0 errors, 0 warnings), and `npm.cmd test` (`vitest run`: 17/17 files, 109/109 tests passing) all passed after final edit.
- **Next Step**: Sync remaining env vars (`SAFE_BROWSING_API_KEY`/`VIRUSTOTAL_API_KEY`, `TREASURY_WALLET_ADDRESS`, `TELEGRAM_BOT_TOKEN`, dedicated `RPC_URL_*`) to Vercel `prj_1zlMVx3HaGkhMZHtsE9nWLqd5x1E`, run `npx drizzle-kit push` if schema changes are pending, commit/redeploy production, and execute **`T-22`** + **`T-23`**.
- **Blockers**: Missing `SAFE_BROWSING_API_KEY`/`VIRUSTOTAL_API_KEY`, `TREASURY_WALLET_ADDRESS`, `TELEGRAM_BOT_TOKEN` on Vercel; missing dedicated `RPC_URL_*` in `.env.local` + Vercel; funded L2 wallet needed for **`T-22`**.

### 2026-12-23 — Security Audit P1 Fixes Complete (`01-sec-fix.md`)
- **Completed**:
  - **INF-01 (`next.config.ts`, `src/lib/security-headers.ts`)**: Disabled `X-Powered-By` (`poweredByHeader: false`) and added `headers()` on `/:path*` returning `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Content-Security-Policy` (`frame-ancestors 'none'`, `object-src 'none'`, Privy/WalletConnect/LI.FI/EVM RPC origins, `upgrade-insecure-requests` in production only).
  - **OFF-03 (`src/lib/url-safety.ts` + API callers)**: Implemented actual `POST https://www.virustotal.com/api/v3/urls` submission on VT `404` (with fail-closed on submission error), added production fail-closed guard `SAFETY_SCAN_UNCONFIGURED` (`503` across `invoices`, `submissions`, `proposals`, `agent/invoices`, `agent/proposals`) when neither `SAFE_BROWSING_API_KEY` nor `VIRUSTOTAL_API_KEY` is configured, and exported `isUrlSafetyScannerConfigured()`.
  - **ON-02 & ON-03 (`src/lib/lifi.ts`, `src/app/api/quote/route.ts`)**: Updated `evaluatePriceImpact` / `computePriceImpactPct` to compute normalized `BigInt` unit deviation (after 30 bps fee) for same-peg routes when USD estimates are empty and block cross-peg routes lacking USD valuation with `UNVERIFIED_PRICE_IMPACT` (`422`); enforced `minAmountOutUnits >= requestedToUnits` on `EXACT_INPUT_FALLBACK` (with one bounded proportional retry or `NO_ROUTE` rejection).
  - **Env & Test Updates**: Documented `RPC_URL_1`/`42161`/`56`/`8453`/`137` in `.env.example`, audited `.env.local` vs Vercel `prj_1zlMVx3HaGkhMZHtsE9nWLqd5x1E` key presence, added P1 regression tests in `tests/{config,security-guards,lifi,quote-api}.test.ts`, aligned `tests/scrapers.test.ts` mock with batched `onConflictDoNothing()`, and wrote `01-sec-fix.md`.
- **Verification**: `npx.cmd tsc --noEmit` (exit 0), `npm.cmd run lint` (exit 0, 0 errors, 1 pre-existing hook warning in `src/app/pay/[slug]/page.tsx:498`), and `npm.cmd test` (`vitest run`: 17/17 files, 109/109 tests passing) all passed after final edit. (`npm run build` not re-run locally in this pass.)
- **Next Step**: Sync remaining env vars (`SAFE_BROWSING_API_KEY`/`VIRUSTOTAL_API_KEY`, `TREASURY_WALLET_ADDRESS`, `TELEGRAM_BOT_TOKEN`, dedicated `RPC_URL_*`) to Vercel `prj_1zlMVx3HaGkhMZHtsE9nWLqd5x1E`, run `npx drizzle-kit push` if schema changes were added, commit/redeploy production, and execute **`T-22`** + **`T-23`**.
- **Blockers**: Missing `SAFE_BROWSING_API_KEY`/`VIRUSTOTAL_API_KEY`, `TREASURY_WALLET_ADDRESS`, `TELEGRAM_BOT_TOKEN` on Vercel; missing dedicated `RPC_URL_*` in `.env.local` + Vercel; funded L2 wallet needed for **`T-22`**.

### 2026-12-23 — Neon & Vercel Database Setup Verified
- **Completed**:
  - **Neon Database (`hira` / `fancy-leaf-78201686`, `aws-ap-southeast-1`)**: Verified all 8 tables and ran 2x `syncOpportunities` live sync (`112` fetched/inserted on run 1, `0` duplicates on run 2; `88` `ACTIVE` + `24` `ARCHIVED` rows).
  - **GitHub Cron (`paksambo/Hira`)**: Set `DATABASE_URL` GitHub Actions secret and verified manual run `51314663189` of `.github/workflows/sync-opportunities.yml` passed (`1m17s`).
  - **Vercel Production (`hira`, `prj_1zlMVx3HaGkhMZHtsE9nWLqd5x1E`)**: Added `.npmrc` (`legacy-peer-deps=true`) to resolve `@privy-io/node` vs `@solana/kit` `ERESOLVE` build error, pointed Vercel `DATABASE_URL` (`production`, `preview`, `development`) to Neon `fancy-leaf-78201686`, and redeployed (`dpl_7HKGQt2N56G9Y3ysSuHsVsYwp2Ye` `READY`).
- **Verification**: Live `GET https://hira-zeta-ochre.vercel.app/api/opportunities?limit=2` returned `200 OK` with Neon rows; `GET /api/invoices/nonexistent-slug-check` returned `404` (`Invoice not found.`).
- **Next Step**: Populate remaining env vars (`HANDOVER_ENCRYPTION_KEY`, Privy, Treasury address, Telegram, Safe Browsing/VirusTotal) in `.env.local` & Vercel, then run **`T-22`** (Mainnet L2 Smoke Test) and complete **`T-23`**.
- **Blockers**: Remaining `.env` keys (Privy, `HANDOVER_ENCRYPTION_KEY`, `TREASURY_WALLET_ADDRESS`, Telegram, URL safety) and funded L2 wallet for `T-22`.

### 2026-12-23 — T-21 Complete & GitHub Repo Initialized
- **Completed**:
  - **T-21**: Added `tests/invariants.test.ts` verifying constitutional guardrails (zero `maxUint256` unlimited ERC-20 approvals, zero server secrets referenced inside `"use client"` components, zero prohibited UI jargon/em dashes in UI files) alongside existing unit & API integration tests.
  - **Bundle Secret Check**: Audited `.next/static` and `src/` `NEXT_PUBLIC_*` usage; zero leaked secret values in client bundles.
  - **Git & GitHub**: Initialized local git repo on `main`, created private GitHub repo `paksambo/Hira`, and pushed initial commit to `origin/main`.
- **Verification**: `npx.cmd tsc --noEmit` (exit 0), `npm.cmd run lint` (0 warnings/errors), `npm.cmd test` (16 test files, 83/83 tests passing), and `npm.cmd run build` (29/29 routes built cleanly) all passed after final edit.
- **Next Step**: Configure missing `.env.local` credentials and execute **`T-22`** (Mainnet L2 Smoke Test $1–$5), followed by **`T-23`** (Vercel Production Deploy + GitHub Secret `DATABASE_URL` for Cron).
- **Blockers**: Missing `.env.local` production/test credentials (only `DATABASE_URL` is currently populated), funded EVM wallet for real $1–$5 smoke test (`T-22`), and Vercel CLI/account deployment setup (`T-23`).

### 2026-12-23 — Phase 3 Complete (T-10..T-20)
- **Completed**:
  - **T-10 & T-12 (Workspace Shell, Bento Dashboard & Invoices UI)**: Implemented `src/components/workspace/workspace-context.tsx`, `src/app/(workspace)/layout.tsx` (240px sidebar, mobile drawer, `Talent | Company` switcher), `src/app/(workspace)/dashboard/page.tsx` (12-col adaptive Bento grid), `src/app/(workspace)/invoices/page.tsx`, and `src/app/(workspace)/invoices/new/page.tsx` (2-col builder with sequential 1–5 milestones, handover URL/note, and live `/pay/[slug]` preview).
  - **T-11, T-13, T-14 (Invoices, Quote & Settlement APIs)**: Implemented `/api/invoices`, `/api/invoices/[slug]` (AES-256-GCM handover decrypted only on `COMPLETED`), `/api/quote` (strict `403` sanctions -> `409` milestone lock/expiry -> `400` whitelist -> `422` liquidity gate -> +45s expiry), `/api/payments/track`, and `/api/payments/[attemptId]/status` (atomic `db.batch` `WHERE status != 'COMPLETED'` settlement, sequential milestone unlock, submission `PAID` sync, Telegram alert) + `tests/{invoices,quote,payments}-api.test.ts`.
  - **T-15 & T-16 (Checkout, Direct Send, PDF Receipt & Transactions)**: Implemented `src/app/pay/[slug]/page.tsx` (`520px` distraction-free checkout, 45s timer, exact ERC-20 approval, milestone stepper, handover unlock), `src/app/(workspace)/send/page.tsx`, `src/lib/pdf-receipt.tsx`, `/api/receipt/[attemptId]`, `/api/transactions`, and `src/app/(workspace)/transactions/page.tsx` + `tests/receipt-api.test.ts`.
  - **T-17 & T-18 (Scrapers, Sync Cron & Opportunities APIs)**: Implemented `src/lib/scrapers/{types,classifier}.ts`, `src/lib/scrapers/sources/{remoteok,remotive,weworkremotely,index}.ts`, `scripts/sync-opportunities.ts`, `.github/workflows/sync-opportunities.yml`, and `/api/opportunities` + `[id]`, `submissions`, `select-winner`, `proposals`, `hire` + `tests/{scrapers,opportunities-api}.test.ts`.
  - **T-19 (Opportunities Hub UI & Watermark)**: Implemented `src/lib/watermark.ts` (`HIRA PREVIEW • UNPAID` Canvas stamp + WebCrypto SHA-256), `src/app/opportunities/page.tsx` (Asymmetric Bento Feed), `src/app/opportunities/new/page.tsx`, and `src/app/opportunities/[id]/page.tsx` + `tests/watermark.test.ts`.
  - **T-20 (Connect Your Agent & Settings)**: Implemented `public/skill.md`, `src/lib/agent-scopes.ts` & `src/lib/agent-auth.ts`, `/api/settings/{profile,telegram,agent-keys,agent-keys/[id]}`, `/api/agent/{opportunities,invoices,proposals}` (Read & Draft Only), and `src/app/(workspace)/settings/page.tsx` + `tests/agent-api.test.ts`.
- **Verification**: `npx tsc --noEmit` (exit 0), `npm run lint` (0 warnings/errors), `npm test` (15 test files, 80/80 tests passing), and `npm run build` (29/29 routes built cleanly) all passed after final edit.
- **Next Step**: Execute **`T-21`** (`tests/` full integration/security verification pass).
- **Blockers**: Live external services (Privy auth, LI.FI live quotes, Chainalysis RPC, Safe Browsing/VirusTotal, Telegram webhook) require production/test keys in `.env.local` for Phase 4 (`T-22`) mainnet smoke tests.

### 2026-12-23 — Phase 2 Complete (T-05..T-09)
- **Completed**:
  - **T-05**: Implemented `BigInt` money arithmetic utilities in `src/lib/money.ts` (`toBigIntUnits`, `parseTokenAmount`, `formatTokenAmount`, `sumMilestoneUnits`, `applyFeeBps` with safe ceiling gross-up for 30 bps) + `tests/money.test.ts` covering 0/2/6/18 decimals.
  - **T-06**: Implemented `AES-256-GCM` handover encryption (`encryptHandover`, `decryptHandover`) and `sha256Hex` in `src/lib/crypto.ts` + `tests/crypto.test.ts` (round-trip & tampered authTag/ciphertext failures).
  - **T-07**: Added shared Viem public client factory (`src/lib/rpc.ts`), Chainalysis Sanctions Oracle screening (`src/lib/sanctions.ts`, fail-closed), read-only ERC-20 `balanceOf` Proof-of-Funds (`src/lib/proof-of-funds.ts`), and Cloud Allowlist + Google Safe Browsing / VirusTotal URL scanner (`src/lib/url-safety.ts`) + `tests/security-guards.test.ts`.
  - **T-08**: Implemented LI.FI quote & status wrapper (`src/lib/lifi.ts`) with `0.3%` integrator fee, `0.5%`/`1.0%` slippage caps, `toAmount` + same-peg grossed-up `fromAmount` fallback, `> 2%` `HIGH_PRICE_IMPACT` gate, 45s expiry, and status normalization + `tests/lifi.test.ts`.
  - **T-09**: Implemented Telegram Bot helper (`src/lib/telegram.ts`, constant-time webhook secret check, `/start <token>` parser, `sendMessage`, DB link updater) and `POST /api/webhooks/telegram` (`src/app/api/webhooks/telegram/route.ts`) + `tests/telegram.test.ts`.
- **Verification**: `npx tsc --noEmit`, `npm run lint`, `npm test` (7 files, 43/43 tests passing), and `npm run build` (11/11 routes) all passed.
- **Next Step**: Execute **`T-10`** (`src/app/(workspace)/layout.tsx`, `src/app/(workspace)/dashboard/page.tsx`).
- **Blockers**: Live external API integration checks (Chainalysis RPC, LI.FI live quotes, Safe Browsing/VirusTotal, Telegram webhook delivery) depend on `.env.local` credentials and network access during Phase 4 smoke testing; unit tests verify all branches with mocks.

### 2026-12-23 — Phase 1 Complete (T-01..T-04)
- **Completed**:
  - **T-01**: Scaffolded Next.js 15 (`15.5.31`, App Router, TypeScript `strict: true`), Tailwind v4 + shadcn/ui conventions, synced `Assets/ui-ux/hira-tokens.css` into `src/app/globals.css`, copied brand SVGs to `public/brand/` and `src/app/icon.svg`, and installed all core dependencies.
  - **T-02**: Created `src/config/chains.ts` (5 EVM chains: `1`, `42161`, `56`, `8453`, `137`), `src/config/tokens.ts` (verified mainnet `USDC`, `USDT`, `DAI`, `IDRX` addresses + decimals), `src/config/allowlist.ts` (7 HTTPS cloud domains), and `tests/config.test.ts`.
  - **T-03**: Created full 8-table Drizzle schema (`src/db/schema.ts`, `src/db/index.ts`, `drizzle.config.ts`) with `TEXT` BigInt monetary columns, provisioned Neon project `hira` (`fancy-leaf-78201686`), and pushed schema (`drizzle-kit push --force`).
  - **T-04**: Built Privy + Wagmi/Viem providers (`src/app/providers.tsx`), server token verification (`src/lib/auth.ts`), `GET /api/me`, `POST /api/onboarding`, unified `/auth`, 1-screen `/onboarding`, Phase-1 `/dashboard`, and `tests/auth-routing.test.ts`.
- **Verification**: `npx tsc --noEmit`, `npm run lint`, `npm test` (14/14 passing), `npm run build` (10/10 routes), Impeccable detector (`[]`), and Neon table verification all passed.
- **Next Step**: Execute **`T-05`** (`src/lib/money.ts`).
- **Blockers**: Live browser sign-in flow on `/auth` requires `NEXT_PUBLIC_PRIVY_APP_ID` and `PRIVY_APP_SECRET` in `.env.local` (gracefully guarded until configured).

### 2026-12-23 — Path Hygiene & Pre-T-01 Cleanup
- **Completed**: Fixed all doc/asset path mismatches and case sensitivity in `./AGENTS.md` and `./HANDOFF.md` (`.specify/DESIGN.md`, UPPERCASE `.md` filenames), linked `GEMINI.md -> AGENTS.md`, and moved stray `Assets/ui-ux/ui-ux-spec.md.docx` into `_archive/`.
- **Verification**: Verified all Section 4A paths in `./AGENTS.md` resolve to exact-case files on disk.
- **Next Step**: Execute **`T-01`** (Init Next.js 15 App Router, TypeScript strict, Tailwind/shadcn, CSS tokens from `./Assets/ui-ux/hira-tokens.css`, & core dependencies).
- **Blockers**: None.

### 2026-12-23 — Foundation & Brand Architecture Complete
- **Completed**: Finalized and synced `constitution.md`, `spec.md`, `plan.md`, `tasks.md` (`T-01`..`T-23`), `AGENTS.md`, `brand.md`, `product-marketing.md`, `Assets/ui-ux/` (`design.md`, `ui-ux-spec.md`, `hira-tokens.css`, UI SVGs), and `Assets/brand-kit/` (Concept B `hi` Talent Spark SVGs + Brand Kit guide).
- **Verification**: All v0.1 documents synced in Google Drive `Cross-Border/` with superseded drafts moved to `_archive/`.
- **Next Step**: Initialize Next.js 15 repo in Antigravity, copy foundation docs & `/Assets/`, symlink `GEMINI.md -> AGENTS.md`, and execute **`T-01`**.
- **Blockers**: None.

# AGENTS.md — Hira (Global Remote Talent & Freelance Workspace v0.1)

Master instructions for AI coding agents (Google Antigravity, Gemini CLI, Cursor, Codex).
For Gemini CLI / Antigravity compatibility, symlink `GEMINI.md -> AGENTS.md`.

## 1. Session Start & Source of Truth (Read in Order)
0. **`./HANDOFF.md` (READ FIRST EVERY SESSION)** — Check current phase, active blockers, & exact `Next Task` before doing anything.
1. `.specify/CONSTITUTION.md` (non-negotiable security, financial, & scope guardrails)
2. `.specify/SPEC.md` (FR-01..FR-21, AC-01..AC-07)
3. `./PLAN.md` (tech stack, Neon/Drizzle schema, API contracts)
4. `./TASKS.md` (ordered atomic tasks `T-01`..`T-23`)
5. `.specify/BRAND.md` & `./PRODUCT-MARKETING.md` (copy into `./.agents/product-marketing.md` if using marketing skills)
6. `.specify/DESIGN.md` & `./Assets/ui-ux/UI-UX-SPEC.md` (UI/UX architecture & Stitch prompts)

- **No silent drift**: If a change contradicts `CONSTITUTION.md` or `SPEC.md`, stop and flag it.
- **One phase at a time**: Execute `TASKS.md` strictly in order (`T-01` -> `T-23`). Never skip verification gates.

## 2. Hard Security, Financial & Copy Invariants (NEVER VIOLATE)
- **Zero "Web3 / Crypto" UI Copy**: Never put "Web3", "crypto", "wagmi", "gm", or "escrow" in user-facing UI labels, navigation, hero copy, or checkout headers. Position Hira strictly as a **Global Remote Talent & Freelance Workspace**. Exact asset tickers (`USDC`, `USDT`, `DAI`, `IDRX`) appear only in asset selectors and transaction breakdowns.
- **100% Non-Custodial**: Never store private keys, never route funds through a platform wallet, never write custom bridge/swap smart contracts. Funds flow `User Wallet -> LI.FI Audited Router -> Recipient Wallet`.
- **Exact ERC-20 Approval Only**: Never use `MAX_UINT256` / unlimited approval.
- **Zero Floating-Point Money**: Always use native `BigInt` + `viem` (`parseUnits`/`formatUnits`) and store amounts as `TEXT` base units in Neon PostgreSQL.
- **Pre-Quote Guardrails (Strict Order)**: Sanctions Oracle (`403`) -> Sequential Milestone & Expiry (`409`) -> Whitelisted 5 EVM chains (`1`, `42161`, `56`, `8453`, `137`) & tokens (`USDT`, `USDC`, `DAI`, `IDRX`) -> LI.FI `fee: 0.003`, slippage cap (`0.5%`/`1.0%`), & Liquidity Gate (`NO_ROUTE` or `priceImpact > 2%` -> `422`).
- **Dual-Layer Anti-Comot & Safe Links**:
  - Bounty image previews MUST be auto-watermarked client-side (`HTML5 Canvas`: `HIRA PREVIEW • UNPAID`) and hashed with `SHA-256` + timestamp.
  - Every handover/preview URL MUST pass the **Cloud Domain Allowlist** & **URL Safety Scan** (Safe Browsing/VirusTotal) before DB insert.
  - Encrypt handover/master links with `AES-256-GCM`; never return ciphertext or plaintext unless `status === 'COMPLETED'`.
- **Connect Your Agent (Read & Draft Only)**: `/api/agent/*` authenticates via `SHA-256`-hashed `hira_sk_...` keys. Agents MUST NEVER execute or sign fund transfers; they only return `/pay/[slug]` links for human signing.
- **Idempotent Settlement & Zero Secret Leakage**: Every transition to `COMPLETED` runs in a DB transaction with `WHERE status != 'COMPLETED'`. Never expose server secrets in `NEXT_PUBLIC_*`.

## 3. UI & Auth Architecture Rules
- **Unified Auth (`/auth`)**: Single auth page (no separate Login/Sign Up). Auto-route `onboarding_completed === true -> /dashboard`, `false -> /onboarding`.
- **Unified App Shell**: Fixed `240px` left sidebar + `Talent | Company` switcher -> 12-col Bento `/dashboard`.
- **Opportunities (`/opportunities`)**: **Asymmetric Bento Feed** (`6-col` Bounty reward cards, `4-col` Freelance/Contract cards, dark `#09090B` contextual action card every 6–8 items).
- **Checkout (`/pay/[slug]`)**: Distraction-free `520px` single-column, zero sidebar, 45s quote timer, exact approval, sequential milestone stepper, & explicit non-custodial finality note.
- **No Internal Real-Time Chat in v0.1**: Reveal direct Telegram/Email contact after Contract hire.
- **Visual Tokens**: Canvas `#FAFAFA`, Surface `#FFFFFF`, Border `#E4E4E7`, Ink `#09090B`, Accent Emerald `#059669`, Fonts `Plus Jakarta Sans` + `Inter` + `JetBrains Mono` (`tabular-nums`), zero em dashes in UI copy.

## 4. Explicit Repository & Asset Path Map

### A. Docs & Assets
- `./HANDOFF.md` — Living session continuity log (read first, update on every task/session end)
- `.specify/CONSTITUTION.md`
- `.specify/SPEC.md`
- `.specify/DESIGN.md` — Full UI/UX blueprint & Stitch prompts
- `.specify/BRAND.md`
- `./PLAN.md`
- `./TASKS.md`
- `./AGENTS.md` (symlink `./GEMINI.md -> ./AGENTS.md`)
- `./PRODUCT-MARKETING.md`
- `./Assets/ui-ux/UI-UX-SPEC.md` — Frontend component & state rules
- `./Assets/ui-ux/hira-tokens.css` — Import/copy into `./src/app/globals.css`
- `./Assets/ui-ux/hira-logo-light.svg` — Copy to `./public/brand/hira-logo-light.svg`
- `./Assets/ui-ux/hira-logo-dark.svg` — Copy to `./public/brand/hira-logo-dark.svg`
- `./Assets/ui-ux/hira-favicon.svg` — Copy to `./src/app/icon.svg`
- `./Assets/brand-kit/HIRA-BRAND-KIT.md` — Marketing/social/PDF guidelines
- `./Assets/brand-kit/hira-brand-monochrome.svg` — Use inside `./src/lib/pdf-receipt.tsx`
- `./Assets/brand-kit/hira-brand-primary.svg`, `hira-brand-reversed.svg`, `hira-mark-standalone.svg`

### B. Application Target Paths (Next.js 15 App Router)
- `./public/skill.md` — Public Agent Skill (`Connect Your Agent`)
- `./src/config/chains.ts`, `tokens.ts`, `allowlist.ts`
- `./src/db/schema.ts`, `index.ts` & `./drizzle.config.ts`
- `./src/lib/money.ts`, `crypto.ts`, `sanctions.ts`, `lifi.ts`, `url-safety.ts`, `proof-of-funds.ts`, `watermark.ts`, `agent-auth.ts`, `telegram.ts`, `pdf-receipt.tsx`
- `./src/lib/scrapers/types.ts`, `classifier.ts`, `sources/*.ts`
- `./scripts/sync-opportunities.ts` & `./.github/workflows/sync-opportunities.yml`
- `./src/app/providers.tsx`, `layout.tsx`, `globals.css`, `icon.svg`
- `./src/app/auth/page.tsx`, `onboarding/page.tsx`
- `./src/app/(workspace)/layout.tsx`, `dashboard/page.tsx`, `invoices/page.tsx`, `invoices/new/page.tsx`, `send/page.tsx`, `transactions/page.tsx`, `settings/page.tsx`
- `./src/app/opportunities/page.tsx`, `opportunities/new/page.tsx`, `opportunities/[id]/page.tsx`
- `./src/app/pay/[slug]/page.tsx`
- `./src/app/api/me/route.ts`, `onboarding/route.ts`
- `./src/app/api/invoices/route.ts`, `invoices/[slug]/route.ts`
- `./src/app/api/quote/route.ts`
- `./src/app/api/payments/track/route.ts`, `payments/[attemptId]/status/route.ts`
- `./src/app/api/receipt/[attemptId]/route.ts`
- `./src/app/api/opportunities/route.ts`, `opportunities/[id]/{submissions,select-winner,proposals,hire}/route.ts`
- `./src/app/api/settings/agent-keys/route.ts`, `agent-keys/[id]/route.ts`
- `./src/app/api/agent/{opportunities,invoices,proposals}/route.ts`
- `./src/app/api/webhooks/telegram/route.ts`

## 5. Mandatory Verification & Handoff Before Ending Any Task/Session
1. `npx tsc --noEmit`
2. `npm run lint`
3. `npm test`
4. `npm run build` (at phase boundaries)
5. Mark completed task `[x]` in `./TASKS.md` and update **`./HANDOFF.md`** (`Next Task`, `Active Blockers`, & prepend entry in `Session Log`).

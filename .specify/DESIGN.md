# UI/UX Design Specification — Hira (v0.1)

Complete UI/UX architecture, layout blueprints, design tokens, interactive states, and Google Stitch / Antigravity execution prompts for **Hira** (*Hi-ra*).

**Core Copy & Positioning Constraint:** Strip all "Web3" and "crypto" labels from user-facing UI, navigation, hero copy, and checkout headers. Position Hira strictly as a **Global Remote Talent & Freelance Workspace** with instant cross-border digital payouts (`USDC`, `USDT`, `DAI`, `IDRX` appear only inside functional asset selectors and transaction breakdowns).

---

## 1. UX Flow & Information Architecture

### Unified Auth & App Shell Model
- **Single Auth Page (`/auth`)**: No separate Login/Sign Up pages. Centered `420px` card with `Continue with Wallet` & `Continue with Google / Email`. Smart Auto-Routing: `onboarding_completed = true -> /dashboard` (or `returnTo`), `false -> /onboarding`.
- **1-Screen Onboarding (`/onboarding`)**: Choose initial mode (`Talent` | `Company`), Display Name, optional Email/Telegram handle, and (if Talent) default payout network/asset -> `Continue to Dashboard`.
- **1 Unified Authenticated Shell** (`240px` fixed left sidebar on desktop, slide-over drawer on mobile `< 1024px`) with a **Workspace Mode Switcher** (`Talent` | `Company`) at the top of the sidebar.
- **Transactional Checkout (`/pay/[slug]`)**: Distraction-free single-column (`max-w-[520px]`), zero sidebar, zero job-board links.

### Complete Sitemap (v0.1)
| Zone | Route | Layout Shell | Core User Goal |
| :--- | :--- | :--- | :--- |
| Public | `/` | Top Navbar | Talent-Hub-First hero + 0.3% vs 4% anchor -> browse opportunities or `/auth` |
| Public | `/auth` | Centered Card (`420px`) | Unified Wallet / Social Login -> auto-route `/dashboard` or `/onboarding` |
| Auth | `/onboarding` | Centered Card (`480px`) | 1-screen profile setup (<30s) |
| Public/Auth | `/opportunities` | Top Nav / Sidebar | **Asymmetric Bento Feed** (External + Native `Bounty` / `Contract`) |
| Workspace | `/opportunities/new` | Sidebar + Single Form | Company Mode: Post Native `Bounty` (with `Verify Funds` badge) or `Contract` |
| Public/Auth | `/opportunities/[id]` | Sidebar / Top Nav | Opportunity details, Reputation (`Paid X/Y`), `Submit Work` (Bounty) or `Send Proposal` (Contract) |
| Workspace | `/dashboard` | Sidebar + 12-Col Bento | Adaptive Bento Overview (`Talent` vs `Company`) |
| Workspace | `/invoices` & `/invoices/new` | Sidebar | Manage invoices (`Created` vs `Payables`) & 2-col Invoice Builder (Full/Milestone + Link-Gated Handover) |
| Workspace | `/send` | Sidebar + Card (`560px`) | Direct Send auto-swap without invoice |
| Workspace | `/transactions` | Sidebar + Audit Table | Tx hash audit trail & on-demand PDF Receipts |
| Workspace | `/settings` | Sidebar + Tabs | Profile, Default Payout, **Telegram Bot Link**, & **Connect Your Agent** (`SKILL.md` + `hira_sk_...`) |
| Checkout | `/pay/[slug]` | Distraction-Free (`520px`) | Live 45s quote, exact approve & pay, sequential milestones, & Handover Unlock |

---

## 2. Design Tokens (60-30-10 WCAG AA)
- **60% Surfaces**: Canvas `#FAFAFA`, Surface `#FFFFFF`, Subtle `#F4F4F5`, Border `1px solid #E4E4E7`.
- **30% Ink & CTA**: Primary Ink `#09090B`, Secondary `#52525B`, Muted `#71717A`, Primary Button `#09090B` (hover `#27272A`).
- **10% Accent**: Hira Emerald `#059669` (hover `#047857`, soft `#ECFDF5`, border `#A7F3D0`) strictly for logo spark, `COMPLETED`/`PAID`/`Funds Verified` badges, unlocked handover, & bounty reward anchors.
- **Typography**: `Plus Jakarta Sans` (`600`/`700`, `-0.02em`), `Inter` (`400`/`500`, `15px`–`16px`), `JetBrains Mono` (`tabular-nums` mandatory for all money, fees, 45s timers, addresses, & hashes).
- **Spacing & Radii**: `4px`/`8px` grid, Bento `gap-4` (`16px`), Card radius `12px`, Control radius `8px`, Pill `9999px`.

---

## 3. Screen & Component Blueprint

### 3.1 Unified Sidebar (`240px` Fixed Left)
- **Top**: `hira-logo-light.svg` + Segmented Switcher (`Talent` | `Company`).
- **Talent Nav**: `Overview`, `Opportunities`, `My Invoices`, `Transactions`, `Settings` + Primary CTA `+ New Invoice`.
- **Company Nav**: `Overview`, `Post Opportunity` (`/opportunities/new`), `Direct Send`, `Payables`, `Transactions & Receipts`, `Settings`.
- **Footer**: Wallet Pill (`0x12...ab`) + Quick Link `Connect Agent` (`SKILL.md`) + Telegram Status Dot.

### 3.2 Bento Dashboard (`/dashboard` — 12-Col Grid)
- **Talent Mode**: (1) `6 cols` Total Settled + Pending + `+ Create Invoice`; (2) `6 cols` Active Invoices & Sequential Milestones (max 3 + `Copy Link`); (3) `7 cols` Fresh Opportunities preview; (4) `5 cols` Recent Settlements, Telegram & Agent Status.
- **Company Mode**: (1) `6 cols` Quick Direct Send Launcher + `+ Post Bounty/Contract`; (2) `6 cols` 30-Day Disbursed + Active Bridging; (3) `7 cols` Pending Payables & Active Bounty Submissions (`Review ->`); (4) `5 cols` Latest PDF Receipts & Unlocked Handovers.

### 3.3 Opportunities Hub (`/opportunities` — Asymmetric Bento Feed)
- **Sticky Filter Bar**: Search + `All | Tech | Non-Tech` + `All | Bounty | Contract | Freelance | Remote` + `Origin: All | Native on Hira | External`.
- **12-Col Asymmetric Bento Grid**:
  - **Bounty Card (`col-span-12 md:col-span-6`)**: Emerald reward anchor (`$2,500`, `tabular-nums`), `Funds Verified` Emerald badge (if verified on-chain), Hirer Reputation (`Paid 5/5`), 2-line title, tags, CTA `Submit Work` (Native) or `Apply ↗` (External).
  - **Contract / Freelance Card (`col-span-12 md:col-span-4`)**: Category pill (`TECH`/`NON-TECH`), company, budget/rate, CTA `Send Proposal` (Native) or `Apply ↗` (External).
  - **Contextual Dark Card (every 6–8 items, `col-span-12 md:col-span-4`, `#09090B`)**: Alternates between *Create 0.3% Invoice*, *Connect Telegram Alerts*, and *Connect Your AI Agent (`SKILL.md`)*.

### 3.4 Native Bounty Submission Modal (Dual-Layer Anti-Comot)
- **Box 1 — Public Preview**: Image dropzone -> **browser auto-stamps diagonal `HIRA PREVIEW • UNPAID` watermark via HTML5 Canvas** in <1s (or paste view-only Loom/Figma/Demo URL).
- **Box 2 — Locked Master Deliverable**: Paste cloud link (validated against Cloud Domain Allowlist + Safe Browsing API) + optional access password -> encrypted `AES-256-GCM` -> shows `SHA-256 Proof-of-Authorship` badge upon submit.
- **Company Review View**: View watermarked previews -> click `Select Winner & Pay` -> auto-generates `/pay/[slug]` -> upon `COMPLETED`, Master Deliverable unlocks automatically.

### 3.5 Settings — Connect Your Agent (`/settings?tab=agent`)
- Clean card: *"Connect Your Personal AI Agent"* — 1-click **`Generate API Key`** (`hira_sk_...`, shown once, revocable) + **`Download SKILL.md`** / copy URL (`https://<domain>/skill.md`) + explicit security pill: **`Read & Draft Only · Zero Autonomous Transfers`**.

### 3.6 Distraction-Free Checkout (`/pay/[slug]`)
- Centered `520px` card, zero sidebar, header `hira` + `Global Freelance Workspace`, Sequential Milestone Stepper, Source Network/Asset selector, Upfront Quote Box (`0.3%` fee, gas, `minAmountOut`, 45s countdown bar), Liquidity/Sanctions block banners, `Approve Exact Amount` -> `Pay`, Live Tx Tracker, Link-Gated Handover Unlock panel, PDF Receipt download, & non-custodial finality footer.

---

## 4. Google Stitch / Antigravity Execution Prompts

### Prompt A — Unified Auth (`/auth`) & Bento Dashboard (`/dashboard`)
```text
Design two connected light-first screens for "Hira — Global Remote Talent & Freelance Workspace" (Swiss fintech clarity; strictly NO "Web3", "crypto", or neon gradients):
1. Single Auth Page (/auth): Centered 420px white card on #FAFAFA canvas, 1px #E4E4E7 border, "hira" logo (obsidian + emerald spark), headline "Continue to Hira", two equal buttons: "Continue with Wallet" (#09090B) and "Continue with Google / Email" (outline). Zero Login/Sign Up tabs.
2. Bento Dashboard (/dashboard): Fixed 240px left sidebar with "hira" logo, segmented switcher ("Talent" | "Company"), clean nav, "+ New Invoice" CTA, and bottom wallet + "Connect Agent" pill. 12-column Bento grid (16px gap, 12px radius, Plus Jakarta Sans + Inter + JetBrains Mono tabular-nums): Total Settled ($4,850.00), Active Sequential Milestones (Copy Link), Curated Global Opportunities, and Settlement/Telegram Pulse.
```

### Prompt B — Asymmetric Bento Opportunities + Dual-Layer Submission
```text
Design the "Opportunities" page for "Hira" (NO "Web3" or "crypto" labels anywhere). Canvas #FAFAFA, cards #FFFFFF, 1px #E4E4E7 border, ink #09090B, Emerald #059669 strictly for bounty amounts and "Funds Verified" badges.
Sticky filter bar: search, "All | Tech | Non-Tech", "Bounty | Contract | Freelance", and "Native on Hira" toggle.
12-column Asymmetric Bento Feed: 6-col Bounty cards with bold Emerald compensation ($2,500 in JetBrains Mono), "Funds Verified" badge, "Paid 5/5" hirer reputation, and "Submit Work" CTA; 4-col Contract/Freelance cards; every 6th card is a #09090B dark action card ("Connect your AI Agent with SKILL.md" or "Create a 0.3% Invoice"). Include a clean "Submit Work" modal with two stacked sections: (1) Auto-Watermarked Preview Upload and (2) Encrypted Master Deliverable Link (Drive/GitHub/Figma allowlist).
```

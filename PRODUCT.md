# Hira — Product Truth (`PRODUCT.md`)

**Version:** 0.1.0  
**Product Name:** Hira  
**Category:** Global Remote Talent & Freelance Workspace with Non-Custodial Cross-Border Settlement  
**Last Updated:** 2026-12-24

---

## 1. Product Summary

Hira is a unified workspace where global remote talent and hiring teams discover work, protect deliverables until payment clears, and settle cross-border stablecoin invoices or direct payouts with **0% direct transfers · 0.3% swaps & bridges**.

Every user operates from one account with an instant workspace mode toggle between **Talent** and **Company** (`TALENT` / `COMPANY`), backed by non-custodial wallet settlement and optional embedded wallet creation through Privy.

---

## 2. Target Audiences & Workspace Modes

### Talent (`TALENT`)
Independent contractors, engineers, designers, and remote professionals who need to:
- Browse curated remote roles, freelance engagements, contracts, and bounties (`/opportunities`).
- Submit watermarked or view-only work previews on bounties while keeping master deliverables encrypted until settlement clears.
- Submit proposals on native contracts with portfolio links and proposed budgets.
- Create hosted cross-border invoice links (`/pay/[slug]`) with full or sequential milestone schedules and payment-gated deliverable handover.
- Track settlement status, transaction history, and downloadable PDF receipts.

### Company (`COMPANY`)
Hiring teams, studios, and organizations that need to:
- Post native bounties and contracts (`/opportunities/new`) with optional on-chain proof-of-funds verification (`fundsVerified`).
- Review bounty submissions and contract proposals, select winners, or hire contractors into structured milestone invoices.
- Pay contractor invoices or execute direct wallet-to-wallet payouts (`/send`) across supported EVM chains and whitelisted stablecoins.
- Audit payables, transaction hashes, and on-demand PDF receipts (`/transactions`).

---

## 3. Core Product Flows (Verified Against Codebase)

| Flow | Primary Routes | Implemented Behavior |
|---|---|---|
| **Authentication & Onboarding** | `/auth`, `/onboarding` | Privy authentication via Wallet, Google, or Email; automatic Ethereum embedded wallet provisioning (`createOnLogin: "users-without-wallets"`); mode selection (`TALENT` / `COMPANY`), profile setup, and default payout chain/asset preference. Privy/WalletConnect is deferred off `/` to avoid pre-consent third-party telemetry. |
| **Opportunities Feed & Hiring** | `/opportunities`, `/opportunities/[id]`, `/opportunities/new` | Combines `NATIVE` opportunities posted on Hira (`BOUNTY`, `CONTRACT`, `FREELANCE`, `REMOTE`) and `EXTERNAL` aggregated listings from RemoteOK, Remotive, and WeWorkRemotely (`TECH` and `NON_TECH`). Supports bounty submissions (watermarked image preview or view-only URL + encrypted master deliverable + `SHA-256` fingerprint) and contract proposals. |
| **Invoices & Hosted Checkout** | `/invoices`, `/invoices/new`, `/pay/[slug]` | Supports `FULL` and sequential `MILESTONE` (2–5 steps) invoices with configurable expiry (`3`, `7`, `14`, or `30` days). Uses LI.FI routing for same-chain and cross-chain quotes (`45s` TTL, `2.0%` max price impact guard, `0.5%` same-peg / `1.0%` cross-peg slippage cap) and exact ERC-20 `approve` calls (never unlimited `MAX_UINT256`). |
| **Payment-Gated Handover** | `/invoices/new`, `/pay/[slug]`, `/opportunities/[id]` | Deliverable URLs and notes are encrypted at rest with `AES-256-GCM` and restricted to HTTPS allowlisted cloud domains (`drive.google.com`, `dropbox.com`, `figma.com`, `github.com`, `notion.so`, `loom.com`, `vimeo.com`). Decryption unlocks only after payment settlement is verified. |
| **Direct Send & Receipts** | `/send`, `/transactions`, `/api/receipt/[attemptId]` | Non-custodial direct stablecoin transfers across supported EVM networks, unified transaction history, block explorer links, and server-generated PDF receipts (`@react-pdf/renderer`). |
| **Telegram Alerts** | `/settings?tab=telegram` | Tokenized Telegram bot deep-link to receive settlement and workspace notifications. |
| **AI Agent Integration (`SKILL.md`)** | `/settings?tab=agent`, `/skill.md`, `/api/agent/*` | Scoped Bearer API keys (`SHA-256` hashed at rest) strictly limited to **Read & Draft Only** (`opportunities:read`, `invoices:read`, `invoices:write`, `proposals:write`). Agents can search opportunities, read invoice status, draft `/pay/[slug]` links, and submit proposals—never sign or broadcast transactions. |

---

## 4. Supported Networks, Assets & Fee Parameters

- **Platform Fee:** **0% direct transfers · 0.3% swaps & bridges** (`0 bps` on same-network, same-token ERC-20 transfers; `30 bps` integrator fee on token swaps and cross-chain bridges, `HIRA_PLATFORM_FEE_RATE = 0.003`).
- **Supported EVM Networks (`src/config/chains.ts`):**
  1. Ethereum (`1`)
  2. Arbitrum One (`42161`)
  3. BNB Smart Chain (`56`)
  4. Base (`8453`, default chain)
  5. Polygon (`137`)
- **Whitelisted Stablecoins (`src/config/tokens.ts`):**
  - `USDC`, `USDT`, `DAI` (USD-pegged, available across all 5 supported networks).
  - `IDRX` (IDR-pegged, available on BSC `56`, Base `8453`, and Polygon `137`).
- **Quote & Safety Guardrails (`src/lib/lifi.ts`):**
  - Quote expiration window: `45` seconds.
  - Price impact safety cap: `2.0%` maximum (routes exceeding cap or missing verifiable valuation are blocked).
  - Slippage cap: `0.5%` for same-peg pairs, `1.0%` for cross-currency pairs.

---

## 5. Allowed vs. Prohibited Product Claims (Copy Truth Boundary)

### Allowed Factual Claims
- `0% direct transfers · 0.3% swaps & bridges` (0% Hira fee on same-network, same-token direct transfers; 0.3% on swaps and cross-chain bridges).
- Non-custodial settlement across Ethereum, Arbitrum, BSC, Base, and Polygon using whitelisted stablecoins (`USDC`, `USDT`, `DAI`, `IDRX`).
- Exact ERC-20 token approvals (no unlimited `MAX_UINT256` approvals).
- Encrypted deliverable handover (`AES-256-GCM`) unlocked only after verified payment settlement.
- Sequential milestone invoicing (2 to 5 milestones) and on-demand PDF receipts.
- Read-and-draft-only AI agent API keys where humans always review and sign `/pay/[slug]` transactions.
- Optional on-chain proof-of-funds verification on native opportunities and creator payout history counts.

### Prohibited Claims (Must Not Appear in UI Copy)
- **Unsourced competitor comparisons:** Do not publish unverified benchmark fees or FX spreads (such as `"~4.0% / $40.00"`) unless accompanied by a verifiable, dated primary source and scope.
- **Unmeasured speed/time promises:** Do not claim unverified durations such as `"30-second profile setup"` or `"in under a minute"`. Describe concrete steps instead.
- **Fabricated social proof or metrics:** No invented user counts, volume totals, customer logos, or fictional testimonials.
- **Overstating agent autonomy:** Never imply AI agents can execute payouts, sign transactions, or access encrypted master deliverables.
- **Fictional persona placeholders:** Avoid invented people/company names (`Nadia Kusuma`, `Northstar Studio`, `Northstar Labs`) in form placeholders; use neutral descriptors (`Your display name`, `Your company name`).

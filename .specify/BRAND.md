# Brand Identity & Design System — Hira (v0.1)

Visual, verbal, and UI engineering guide for **Hira** (*Hi-ra*). Built for direct use in Google Antigravity, Next.js, Tailwind CSS, and shadcn/ui.

## 1. Brand Core
- **Name**: **Hira** (UI wordmark: `hira` | Legal/PDF Receipt: `Hira`)
- **Positioning**: Global Web3 Talent & Freelance Hub with built-in non-custodial stablecoin invoicing and payment-gated file handover.
- **Tagline Options**:
  - Primary (Hero): *Find Web3 work. Get paid in your stablecoin.*
  - Checkout Sub-brand: *Invoiced via Hira. Web3 Freelance Workspace.*
- **Visual Direction**: **Swiss Fintech Clarity meets Modern Talent Workspace.** Calm, high-contrast, light-first interface. Zero dark-neon crypto clichés, zero purple-cyan gradients, zero visual noise.

## 2. Color System (60-30-10 Rule, WCAG AA Verified)

### 60% Dominant Surfaces
- `bg-canvas`: `#FAFAFA` (Warm Off-White page background)
- `bg-surface`: `#FFFFFF` (Primary cards, invoice checkout sheet, modals)
- `bg-subtle`: `#F4F4F5` (Secondary panels, pill backgrounds, table headers)
- `border-default`: `#E4E4E7` (1px hairline structural borders)

### 30% Structural Ink & Hierarchy
- `text-primary`: `#09090B` (Headlines, amounts, primary copy; >18:1 contrast)
- `text-secondary`: `#52525B` (Descriptions, metadata, labels; >7:1 contrast)
- `text-muted`: `#71717A` (Timestamps, placeholders, helper hints)
- `action-primary`: `#09090B` (Primary CTA buttons; hover `#27272A`, text `#FFFFFF`)

### 10% Brand Accent & Semantic Signals
- **Brand Settlement Accent (Hira Emerald)**: `#059669` (Hover `#047857`) — reserved strictly for verified settlement, paid badges, unlocked handovers, and positive conversion cues.
- **Semantic Status Tokens**:
  - `COMPLETED` / `UNLOCKED`: Text `#065F46`, Surface `#ECFDF5`, Border `#A7F3D0`
  - `PROCESSING` / `BRIDGING`: Text `#92400E`, Surface `#FFFBEB`, Border `#FDE68A`
  - `FAILED` / `BLOCKED` / `HIGH_PRICE_IMPACT`: Text `#991B1B`, Surface `#FEF2F2`, Border `#FECACA`
  - `LOCKED` / `EXPIRED`: Text `#3F3F46`, Surface `#F4F4F5`, Border `#D4D4D8`

### Optional Dark Mode Tokens
- `bg-canvas-dark`: `#09090B` | `bg-surface-dark`: `#111114` | `border-dark`: `#27272A` | `text-primary-dark`: `#FAFAFA` | `accent-dark`: `#10B981`

## 3. Typography System
- **Display & Headings**: `Plus Jakarta Sans` (Weights `600`, `700`; letter-spacing `-0.02em`)
- **Body & UI Controls**: `Inter` (Weights `400`, `500`, `600`; base `15px`–`16px`, line-height `1.6`)
- **Financial & On-Chain Data**: `JetBrains Mono` (`font-variant-numeric: tabular-nums`) — **mandatory** for all token amounts, gas/bridge/0.3% fees, `minAmountOut`, 45s quote countdowns, wallet addresses (`0x1234...abcd`), and tx hashes.

## 4. Logo & Mark Direction
- **Symbol Concept**: Minimalist geometric **H** monogram composed of two crisp vertical bars linked by a subtle forward-angled horizontal bar (represents *Talent <-> Client* connection and *Cross-chain Settlement*).
- **Rules**:
  - Must remain legible at `16x16px` (favicon) and monochrome `#09090B` (PDF Receipts).
  - No coin icons, globes, rockets, or glowing drop shadows.
  - Minimum clear space around mark = `0.5x` height of the mark.

## 5. Dual-Surface UI Architecture (Trojan Horse Rule)
1. **Surface A — Web3 Talent Hub (`/opportunities`)**:
   - Scannable list/card grid (`max-w-5xl`), sticky filter bar (`ALL | TECH | NON-TECH` + `FREELANCE | BOUNTY | CONTRACT | REMOTE` + search).
   - Every card shows: Role title, company, category/type pill, compensation (if available), source attribution badge, external Apply button, and a clean sidebar/banner CTA: *"Won a gig? Create a stablecoin invoice in 30s."*
2. **Surface B — Invoice Checkout & Direct Send (`/pay/[slug]`, `/send`)**:
   - Ultra-calm, distraction-free single column (`max-w-[520px]`), zero job-board clutter.
   - Header: `hira` mark + *"Web3 Freelance Workspace"*.
   - Mandatory visual blocks: Milestone sequence stepper (if Milestone), source chain/token selector, upfront fee breakdown (`JetBrains Mono` tabular), 45s quote countdown bar, primary `Approve Exact Amount` -> `Pay` CTA, live status tracker with block explorer links, Link-Gated Handover panel (locked/unlocked state), and explicit footer note: *"Non-custodial on-chain settlement. Funds go directly to recipient and are final."*

## 6. Verbal Identity & Anti-Slop Copy Guardrails
- **Voice**: Direct, Calmly Transparent, Fintech-Clean.
- **Formatting**: Short sentences. Exact figures (`0.3%`, `~45s`, `<= 2%`). No em dashes in UI copy.
- **Banned Words**: `revolutionary`, `seamless`, `frictionless`, `Web3-powered`, `bank-grade`, `guaranteed`, `escrow`, `wagmi`, `gm`, `degen`.
- **Standard UI Microcopy**:
  - Fee anchor: *"0.3% flat fee. No hidden FX spread."*
  - Handover locked: *"Deliverable link unlocks automatically once payment settles on-chain."*
  - Liquidity blocked: *"Price impact exceeds 2% on this route. Switch target token or lower the amount."*

## 7. Ready-to-Use CSS Variables (`globals.css`)
```css
:root {
  --hira-canvas: #FAFAFA;
  --hira-surface: #FFFFFF;
  --hira-subtle: #F4F4F5;
  --hira-border: #E4E4E7;
  --hira-ink: #09090B;
  --hira-ink-secondary: #52525B;
  --hira-ink-muted: #71717A;
  --hira-accent: #059669;
  --hira-accent-hover: #047857;
  --hira-warning: #D97706;
  --hira-danger: #DC2626;
  --radius-card: 12px;
  --radius-control: 8px;
}
```

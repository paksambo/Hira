# Hira Design System & UI Direction (`DESIGN.md`)

**Version:** 0.2  
**Stack:** Next.js 15 App Router, React 19, Tailwind CSS v4, shadcn/ui (`new-york` style), `lucide-react`  
**Canonical Token Source:** `src/app/globals.css`  
**Last Updated:** 2026-12-28

---

## 1. Design Direction & Aesthetic Dials

Hira is a high-trust global freelance workspace and cross-border settlement tool. Its visual language prioritizes **financial clarity, scannable hierarchy, and calm restraint** over marketing spectacle.

Dial: ENERGY 1 / RHYTHM 2 / MOTION 1

| Dial | Setting | Meaning in Hira UI |
|---|---|---|
| **ENERGY** | `1 / 3` (Calm & Institutional) | Crisp `1px` structural borders, restrained sage-neutral monochrome surfaces, obsidian vault anchors, and emerald reserved for verified settlement and primary positive confirmation. No neon glows, purple gradients, or decorative status dots. |
| **RHYTHM** | `2 / 3` (Structured Cadence) | Open vertical spacing on public and auth surfaces; dense, high-signal cards, key-value `<dl>` ledgers, and clean data tables inside the workspace. Every grid row closes cleanly without orphan column gaps. |
| **MOTION** | `1 / 3` (Functional Only) | Subtle `80ms–250ms` state transitions, native `<dialog>` `@starting-style` transitions, and GPU-composited progress transforms (`transform: scaleX()`). Zero gratuitous parallax, bounce, or continuous decorative loops. Strict respect for `prefers-reduced-motion: reduce`. |

---

## 2. Theme Policy (Shipped Dual-Theme)

**Policy:** **Dual-theme (Light + Dark)** with system preference awareness (`prefers-color-scheme`), explicit user override via `next-themes` (`attribute="class"`, `defaultTheme="system"`, `enableSystem`), and automatic Telegram Mini App theme sync on `/tg`.

### Architecture & Implementation Status
- **Active in production (`src/app/globals.css`, `src/app/providers.tsx`):**
  1. `color-scheme: light dark` is declared on `:root` (with explicit `.light` / `.dark` overrides and matching `<meta name="color-scheme" content="light dark">` in `src/app/layout.tsx`) so native controls, scrollbars, and dialogs match the active theme.
  2. `ThemeToggle` is wired across public headers, workspace sidebar/mobile drawer, and Settings.
  3. Every `--hira-*`, `--hira-status-*`, `--hira-vault-*`, `--hira-promo-*`, and `--destructive` token is defined for both `:root` (Light) and `.dark` (Dark) with verified WCAG AA/1.4.11 contrast.
  4. `PrivyProvider` synchronizes `appearance.theme` with the resolved active theme, and `HiraLogo` renders an inline token-driven `<svg>` (`var(--hira-ink)` / `var(--hira-accent)`) with zero dual image preloads.

---

## 3. Color System (60 / 30 / 10 Ratio & WCAG AA Contract)

Hira follows a strict **60% neutral sage-tinted surfaces / 30% obsidian ink & vault anchors / 10% emerald settlement accent** distribution.

### Light Mode Tokens (`:root`)
| Role | Token | Canonical Value | Contrast & Usage Contract |
|---|---|---|---|
| Canvas (60%) | `--hira-canvas` | `#F3F5F3` | Primary page ground |
| Surface (60%) | `--hira-surface` | `#FFFFFF` | Cards, panels, dialogs |
| Subtle surface (60%) | `--hira-subtle` | `#EAECE9` | Secondary fills, pills, active rows |
| Structural Border | `--hira-border` / `--hira-border-hover` | `#DCE0DC` / `#A9B1AB` | Card & section dividers |
| Form Control Border | `--hira-input-border` / `--hira-input-border-hover` | `#76807B` / `#525C57` | `>= 3.0:1` WCAG 1.4.11 on `#FFFFFF` (`4.08:1`) |
| Primary Ink / CTA (30%) | `--hira-ink` / `--hira-cta-bg` | `#0B0D0E` (hover `#212628`, text `#FFFFFF`) | Primary typography and high-contrast buttons |
| Secondary / Muted Ink (30%) | `--hira-ink-secondary` / `--hira-ink-muted` | `#424B4F` / `#586266` | Both `>= 4.5:1` on `#FFFFFF`, `#F3F5F3`, and `#EAECE9` |
| Obsidian Vault Anchor (30%) | `--hira-vault-bg` / `-surface` / `-border` / `-fg` / `-muted` | `#0D1111` / `#161C1B` / `#252E2C` / `#F7FAF8` / `#B6C2BE` | High-authority wallet & handover preview anchor |
| Brand Emerald Accent (10%) | `--hira-accent` / `-text` / `-bg` / `-hover` / `-fg` | `#059669` / `#047857` / `#047857` / `#065F46` / `#FFFFFF` | `#059669` for icons/marks (`>= 3.0:1`); `#047857` (`5.48:1`) for small text and white-text buttons |
| Accent Soft / Border | `--hira-accent-soft` / `--hira-accent-border` | `#E6F7F0` / `#9CE0C5` | Positive callouts and paid states |
| Semantic Status | `--hira-status-paid-*` / `pending-*` / `error-*` / `locked-*` | Paid `#E6F7F0`/`#065F46`, Pending `#FEF7E6`/`#92400E` (bar `#B45309`), Error `#FEF1F1`/`#991B1B`, Locked `#EAECE9`/`#3B4346` | All foreground/background pairs `>= 4.5:1`; bars `>= 3.0:1` |
| Destructive | `--destructive` / `--destructive-foreground` | `#DC2626` / `#FFFFFF` | `>= 4.5:1` |

### Dark Mode Tokens (`.dark`)
| Role | Token | Canonical Value | Contrast & Usage Contract |
|---|---|---|---|
| Canvas / Surface / Subtle | `--hira-canvas` / `--hira-surface` / `--hira-subtle` | `#090B0B` / `#111414` / `#181D1D` | Deep obsidian ground hierarchy |
| Structural / Control Border | `--hira-border` / `--hira-input-border` | `#252C2B` / `#606E6B` | Form borders `>= 3.0:1` on `#111414` (`3.47:1`) |
| Primary / Secondary / Muted Ink | `--hira-ink` / `--hira-ink-secondary` / `--hira-ink-muted` | `#F4F7F5` / `#C6D0CC` / `#93A09B` | All `>= 4.5:1` on dark surfaces |
| Primary CTA | `--hira-cta-bg` / `--hira-cta-hover` / `--hira-cta-text` | `#F4F7F5` / `#DCE3DF` / `#090B0B` | High-contrast monochrome action |
| Elevated Vault Anchor | `--hira-vault-bg` / `-surface` / `-border` / `-fg` / `-muted` | `#151E1C` / `#1D2A27` / `#2E423D` / `#F4F7F5` / `#B4C6BF` | Elevated above `.hira-card` with subtle top-hairline emerald sheen |
| Brand Emerald Accent | `--hira-accent` / `-text` / `-bg` / `-fg` / `-soft` / `-border` | `#10B981` / `#34D399` / `#10B981` / `#042117` / `#06281E` / `#0B5C43` | Dark `#042117` text on `#10B981` button fills; `#34D399` text on dark grounds |
| Semantic Status | `--hira-status-*` | Paid `#06281E`/`#6EE7B7`, Pending `#3D1A04`/`#FDE68A` (bar `#F59E0B`), Error `#3F0A0A`/`#FCA5A5`, Locked `#1E2423`/`#C6D0CC` | All pairs `>= 4.5:1` |
| Destructive | `--destructive` / `--destructive-foreground` | `#C51E1E` / `#FAFAFA` | `5.62:1` text contrast |

### Contrast Hard Gate
- Normal body/UI text (`< 18px` or `< 14px` bold): minimum **4.5:1** contrast ratio against its immediate background in both Light and Dark themes.
- Large text (`>= 18px` or `>= 14px` bold) and non-text UI indicators (input borders, focus rings, progress bars, active markers): minimum **3.0:1**.
- No raw hardcoded theme-breaking colors (`bg-white`, `text-zinc-500`, `hover:bg-black/5`, raw hex) in UI components, with the sole functional exception of the white quiet-zone container behind QR codes.

---

## 4. Typography & Numeric Discipline

Loaded via `next/font/google` in `src/app/layout.tsx` with `display: "swap"`:

| Role | Font Family | Weights | CSS Variable | Usage Rules |
|---|---|---|---|---|
| **Display / Headings** | `Plus Jakarta Sans` | `600`, `700` | `--font-plus-jakarta-sans` (`--font-display`) | `h1`–`h4`, `letter-spacing: -0.02em`, `text-wrap: balance`. Strictly **one `<h1>` per route** (modals and `<aside>` use `<h2>`). |
| **Body & Controls** | `Inter` | `400`, `500`, `600` | `--font-inter` (`--font-sans`) | Default UI copy (`line-height: 1.6`). All `<input>`, `<select>`, and `<textarea>` remain `>= 16px` (`text-base`) on mobile viewports to prevent iOS Safari auto-zoom. |
| **Financial & Technical** | `JetBrains Mono` | `400`, `500`, `600` | `--font-jetbrains-mono` (`--font-mono`) | Always applied via `.tabular-money` (`font-variant-numeric: tabular-nums`) on currency amounts, fee breakdowns, wallet addresses, transaction hashes, API key prefixes, and countdown timers. |

---

## 5. Iconography, Badges & Button Arrow Policy

### Icon Set (`lucide-react`)
- **Decision:** Standardized on `lucide-react` (`components.json` `iconLibrary: "lucide"`), paired with custom crisp SVG token marks in `src/components/ui/token-icon.tsx` (`USDC`, `USDT`, `DAI`, `IDRX`) and inline SVG `HiraLogo`.
- **Rules:** Decorative icons paired with visible text carry `aria-hidden="true"`. Standalone SVGs with `aria-label` carry `role="img"`. Icon-only buttons carry an explicit `aria-label` and meet the `44×44px` minimum touch target.

### Badges & Status Indicators
- **No decorative status dots:** Small colored circles are reserved exclusively for real active states (such as active navigation route indicators). Never attach dots to static labels like wallet type, fee captions, or static chain route pills.
- **Restraint on card headers:** Opportunity cards display at most **2 header pills** (job format + `Funds verified` when active); origin and category render as calm inline metadata (`On Hira · Tech`).

### CTA Labels & Arrow Restraint
- Reserve `ArrowRight` for directional step transitions (landing hero entry, onboarding progression).
- Reserve `ArrowUpRight` / `ExternalLink` strictly for off-site URLs or links opening in a new tab.
- Reserve `Plus` for entity creation (`New invoice`, `Post opportunity`).
- **One route, one canonical label:**
  - `/auth` → `Sign in` (header) / `Open workspace` (hero)
  - `/invoices/new` → `New invoice`
  - `/opportunities/new` → `Post opportunity`
  - `/opportunities` → `Browse opportunities`
  - `/send` → `Wallet & Send`

---

## 6. Layout, Radii, Motion & Component Primitives

### Geometry & Surfaces
- Card radius: `--hira-radius-card: 14px`
- Control radius: `--hira-radius-control: 9px` (`--radius: 0.5625rem`)
- Pill radius: `--hira-radius-pill: 9999px`
- Workspace shell: Fixed `240px` desktop sidebar (`lg:w-[240px]`), `max-w-6xl` content container; sticky `h-16` mobile top bar with slide-over navigation drawer (`< lg`) and `inert` background isolation.
- Public & authenticated opportunity routes share `OpportunitiesHeader` for seamless mode and dashboard continuity.

### Shipped Component Primitives (`src/components/ui/`)
- `Button`, `Input`, `Select`, `Textarea`, `StatusBadge`, `Dialog`, `CopyButton`, `HiraLogo`, `TokenIcon`, `ThemeToggle`, `SkipLink`, `PublicFooter`, `PublicDocShell`.
- Shared currency & status formatters live in `src/lib/money.ts`, `src/lib/fx-format.ts`, `src/lib/status.ts`, and `src/lib/wallet-errors.ts`.

### Motion & Performance Rules
- Motion tokens (`src/app/globals.css`): `--duration-stagger: 40ms`, `--duration-micro: 80ms`, `--duration-quick: 150ms`, `--duration-fast: 250ms`, `--duration-medium: 350ms`, `--ease-smooth-out: cubic-bezier(0.22, 1, 0.36, 1)`.
- Prefer GPU-composited properties (`transform`, `opacity`) over layout properties (`width`, `height`, `top`, `left`). Quote countdown bars animate `transform: scaleX(...)` from `origin-left`.
- `@media (prefers-reduced-motion: reduce)` selectively disables decorative entrance/hover transforms and pulse animations, shortens dialog fades to `100ms`, and slows `.animate-spin` to `4s` without blanket-killing state transitions.
- Heavy Web3 providers (`PrivyProvider`, `WagmiProvider`, `viem/chains`) are excluded from `/` and `/tg`, and hydrate non-blockingly on public routes; `@lifi/sdk` stays strictly server-side (`src/lib/fx.ts` vs client-safe `src/lib/fx-format.ts`).

---

## 7. Accessibility & Interaction Non-Negotiables

1. **Touch Targets & Spacing:** All interactive controls outside running prose paragraphs are at least `44×44px` (`min-h-11`, plus `min-w-11` for icon buttons) with at least `8px` (`gap-2`) spacing and zero horizontal overflow down to `320px`.
2. **Focus Visibility & Management:** Global `:focus-visible` outline (`2px solid var(--hira-accent-text)`, `2px` offset) excluding `[tabindex="-1"]`; consistent `has-[:focus-visible]:outline-[var(--hira-accent-text)]` rings on all radio/checkbox card selectors and file dropzones; `<Dialog>` uses `closedby="any"` + `pointerdown/pointerup` backdrop guard, `max-h-[calc(100dvh-2rem)] overflow-y-auto`, and focus return to opener; mobile drawer applies `inert` to background shell.
3. **Keyboard Patterns:** ARIA `tablist`/`tab`/`tabpanel` with roving `tabIndex` and `ArrowLeft`/`ArrowRight`/`Home`/`End` navigation; `/` shortcut focuses list search inputs on list pages (`/opportunities`, `/invoices`, `/transactions`).
4. **Landmarks & Skip Links:** Every full page provides a keyboard-accessible `Skip to main content` link (`#main-content`), `<header>`, `<main id="main-content">`, and `<footer>`.
5. **Accessible Forms, Tables & Live Regions:** Consistent `noValidate` with full-pass inline per-field errors (`aria-invalid` + `aria-describedby`), focus moved to the first invalid field or error summary; responsive tables separate mobile card lists (`md:hidden`) from semantic `<table>` (`hidden md:table`); `<CopyButton>` announces copy success via `role="status"` and quote expirations announce via `role="alert"`.

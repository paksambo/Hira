# Hira — Design System & UI Direction (`DESIGN.md`)

**Version:** 0.1  
**Stack:** Next.js 15 App Router, React 19, Tailwind CSS v4, shadcn/ui (`new-york` style, Zinc base), `lucide-react`  
**Canonical Token Source:** `src/app/globals.css` *(supersedes the legacy unshipped `Assets/ui-ux/hira-tokens.css` reference)*  
**Last Updated:** 2026-12-24

---

## 1. Design Direction & Aesthetic Dials

Hira is a high-trust global freelance workspace and cross-border settlement tool. Its visual language prioritizes **financial clarity, scannable hierarchy, and calm restraint** over marketing spectacle.

| Dial | Setting | Meaning in Hira UI |
|---|---|---|
| **ENERGY** | `2 / 5` (Calm & Institutional) | Crisp `1px` structural borders, restrained monochrome surfaces, emerald reserved for verified settlement and primary positive confirmation. No neon glows, purple gradients, or decorative noise. |
| **RHYTHM** | `3 / 5` (Structured Cadence) | Open vertical spacing on public/auth surfaces; dense, high-signal cards, key-value `<dl>` ledgers, and clean data tables inside the workspace. Every grid row closes cleanly without orphan column gaps. |
| **MOTION** | `2 / 5` (Functional Only) | Subtle `150ms` state transitions and GPU-composited progress transforms (`transform: scaleX()`). Zero gratuitous parallax, bounce, or continuous decorative loops. Strict respect for `prefers-reduced-motion: reduce`. |

---

## 2. Theme Policy (Approved Decision)

**Policy:** **Dual-theme (Light + Dark)** with system preference awareness (`prefers-color-scheme`) and explicit user override.

### Architecture & Implementation Status
- **Baseline today (`src/app/globals.css`):** Light tokens on `:root` and initial `.dark` surface/ink/accent overrides exist, while runtime switching, `color-scheme`, dark status tokens, and dark SVG branding are not yet wired.
- **Target completion (Phase 1 — Task 1.1):**
  1. Declare `color-scheme: light dark` on `:root` (and matching `<meta name="color-scheme" content="light dark">` in `src/app/layout.tsx`) so native browser controls, scrollbars, and dialogs match the active theme.
  2. Integrate `next-themes` (`attribute="class"`, `defaultTheme="system"`, `enableSystem`) with an accessible theme toggle in Settings and Sidebar.
  3. Override every `--hira-status-*-bg/fg`, `--hira-ink-muted`, and semantic border/surface token inside `.dark` so all text/surface combinations satisfy WCAG AA (`>= 4.5:1`).
  4. Replace hardcoded light hex utilities (`bg-white`, `border-[#FECACA]`, `border-[#FDE68A]`, `bg-[#D4D4D8]`) with semantic CSS variables.
  5. Synchronize Privy's `appearance.theme` with the resolved active theme and ship an adaptive or dark logo variant alongside `public/brand/hira-logo-light.svg`.

---

## 3. Color System (60 / 30 / 10 Ratio & WCAG AA Contract)

Hira follows a strict **60% neutral surfaces / 30% monochrome ink & primary actions / 10% emerald settlement accent** distribution.

### Light Mode Tokens
| Role | Token | Current Value | Target AA Standard (Task 1.1) |
|---|---|---|---|
| Canvas (60%) | `--hira-canvas` | `#FAFAFA` | `#FAFAFA` |
| Surface (60%) | `--hira-surface` | `#FFFFFF` | `#FFFFFF` |
| Subtle surface (60%) | `--hira-subtle` | `#F4F4F5` | `#F4F4F5` |
| Border | `--hira-border` | `#E4E4E7` | `#E4E4E7` |
| Primary Ink / CTA (30%) | `--hira-ink` / `--hira-cta-bg` | `#09090B` | `#09090B` (hover `#27272A`, text `#FFFFFF`) |
| Secondary Ink (30%) | `--hira-ink-secondary` | `#52525B` | `#52525B` (`>= 7.0:1` on `#FFFFFF`) |
| Muted Ink (30%) | `--hira-ink-muted` | `#71717A` *(4.39:1 on `#F4F4F5` — fails AA)* | Darken to `#52525B` or `#5E5E66` (`>= 4.5:1` on `#F4F4F5` & `#FAFAFA`) |
| Brand Accent (10%) | `--hira-accent` | `#059669` *(3.77:1 on `#FFFFFF` — fails AA for small text & white button text)* | Reserve `#059669` for large icons/marks; use `#047857` / `#065F46` for small emerald text and white-text emerald buttons (`>= 4.5:1`) |
| Accent Soft / Border | `--hira-accent-soft` / `--hira-accent-border` | `#ECFDF5` / `#A7F3D0` | `#ECFDF5` / `#A7F3D0` |

### Dark Mode Tokens (Dual-Theme Target — Task 1.1)
| Role | Token | Value / Contract |
|---|---|---|
| Canvas / Surface / Subtle / Border | `--hira-canvas` / `--hira-surface` / `--hira-subtle` / `--hira-border` | `#09090B` / `#111114` / `#18181B` / `#27272A` |
| Primary Ink / CTA | `--hira-ink` / `--hira-cta-bg` | `#FAFAFA` (hover `#E4E4E7`, CTA text `#09090B`) |
| Secondary / Muted Ink | `--hira-ink-secondary` / `--hira-ink-muted` | Secondary `#D4D4D8` or `#A1A1AA`; Muted must achieve `>= 4.5:1` on `#18181B` (e.g., `#A1A1AA` — replacing current `#71717A`) |
| Brand Accent | `--hira-accent` / `--hira-accent-soft` / `--hira-accent-border` | `#10B981` (paired with dark text `#052E16` on solid fills, or light emerald `#34D399` for small text on dark surfaces `>= 4.5:1`) |
| Semantic Status (`paid`, `pending`, `error`, `locked`) | `--hira-status-*-bg` / `--hira-status-*-fg` | Explicit dark tinted surfaces with high-contrast light foregrounds (`>= 4.5:1` in dark mode) |

### Contrast Hard Gate
- Normal body/UI text (`< 18px` or `< 14px` bold): minimum **4.5:1** contrast ratio against its immediate background in both Light and Dark themes.
- Large text (`>= 18px` or `>= 14px` bold) and non-text UI indicators (borders, focus rings, active markers): minimum **3.0:1**.

---

## 4. Typography & Numeric Discipline

Loaded via `next/font/google` in `src/app/layout.tsx` with `display: "swap"`:

| Role | Font Family | Weights | CSS Variable | Usage Rules |
|---|---|---|---|---|
| **Display / Headings** | `Plus Jakarta Sans` | `600`, `700` | `--font-plus-jakarta-sans` (`--font-display`) | `h1`–`h4`, `letter-spacing: -0.02em`, `text-wrap: balance`. Strictly **one `<h1>` per route** (modals use `<h2>`). |
| **Body & Controls** | `Inter` | `400`, `500`, `600` | `--font-inter` (`--font-sans`) | Default UI copy (`line-height: 1.6`). All `<input>`, `<select>`, and `<textarea>` must stay `>= 16px` (`text-base`) on mobile viewports to prevent iOS Safari auto-zoom. |
| **Financial & Technical** | `JetBrains Mono` | `400`, `500`, `600` | `--font-jetbrains-mono` (`--font-mono`) | Always applied via `.tabular-money` (`font-variant-numeric: tabular-nums`) on currency amounts, fee breakdowns, wallet addresses, transaction hashes, API key prefixes, and countdown timers. |

---

## 5. Iconography & Button Arrow Policy

### Icon Set (`lucide-react`)
- **Decision:** Standardized on `lucide-react` (`components.json` `iconLibrary: "lucide"`).
- **Rationale:** Uniform `2px` geometric stroke weight matches `Plus Jakarta Sans` and `Inter`, covers financial/escrow/messaging concepts without mixing libraries, and tree-shakes cleanly per component.
- **Rules:** Decorative icons paired with visible text must carry `aria-hidden="true"`. Icon-only buttons must have an explicit `aria-label` and meet the `44×44px` minimum touch target.

### CTA Labels & Arrow Restraint
- **Arrow restraint:** Do not place `ArrowRight` on every primary button by default. Reserve:
  - `ArrowRight` for directional step transitions (e.g., landing hero entry or onboarding progression).
  - `ArrowUpRight` / `ExternalLink` strictly for off-site URLs or links opening in a new tab.
  - `Plus` for entity creation (`New Invoice`, `Post Opportunity`).
- **One route, one primary CTA label** (enforced in Phase 4 — Task 4.3):
  - `/auth` → `Sign in` (header) / `Open Workspace` (hero)
  - `/invoices/new` → `New Invoice`
  - `/opportunities/new` → `Post Opportunity`
  - `/opportunities` → `Browse Opportunities`

---

## 6. Layout, Radii, Motion & Component Primitives

### Geometry & Surfaces
- Card radius: `--hira-radius-card: 12px`
- Control radius: `--hira-radius-control: 8px`
- Pill radius: `--hira-radius-pill: 9999px`
- Workspace shell: Fixed `240px` desktop sidebar (`lg:w-[240px]`), `max-w-6xl` content container; sticky `h-16` mobile top bar with slide-over navigation drawer (`< lg`).
- Bento grids (`/opportunities`): Must resolve cleanly on the 12-column desktop grid without orphan column holes, and must not trap mobile viewports with tall multi-row sticky filter bars.

### Component Primitives (`src/components/ui/`)
- Existing: `Button`, `Input`.
- Planned extraction (Phase 1 — Task 1.3): `Select`, `Textarea`, `StatusBadge`, `Card`, `Tabs`, `Dialog`, plus complete shadcn semantic mappings in `@theme inline` (`src/app/globals.css`) and a shared status label formatter (`Settled` / `Completed` / `Awaiting Payment`) across all routes.

### Motion & Performance Rules
- Prefer GPU-composited properties (`transform`, `opacity`) over layout properties (`width`, `height`, `top`, `left`). Quote countdown bars must animate `transform: scaleX(...)` from `origin-left`, not `width`.
- Provide `@media (prefers-reduced-motion: reduce)` in `src/app/globals.css` to replace repeating pulse/spin motion with static or minimal state indicators without hiding status feedback.
- Every `<img>` must declare explicit `width` and `height` or sit inside a fixed `aspect-*` container to prevent CLS.
- Heavy Web3 providers (`PrivyProvider`, `WagmiProvider`, `viem/chains`) must stay dynamically split off `/` (Phase 4 — Task 4.2).

---

## 7. Accessibility & Interaction Non-Negotiables

1. **Touch Targets & Spacing:** All interactive controls outside running prose paragraphs must be at least `44×44px` (`min-h-11`, plus `min-w-11` for icon buttons) on touch/mobile viewports, with at least `8px` (`gap-2`) between adjacent filter pills or buttons.
2. **Focus Visibility & Management:** Global `:focus-visible` outline (`2px solid var(--hira-ink)`, `2px` offset) excluding `[tabindex="-1"]`; `has-[:focus-visible]` rings on all radio/checkbox card selectors; focus return to opener when closing `<dialog>` modals; focus trap and `body` scroll lock when the mobile workspace drawer is open.
3. **Keyboard Patterns:** ARIA `tablist`/`tab`/`tabpanel` with roving `tabIndex` and `ArrowLeft`/`ArrowRight`/`Home`/`End` navigation, plus Forced Colors-safe `border-b-2` active indicators.
4. **Landmarks & Skip Links:** Every full page provides a keyboard-accessible `Skip to main content` link (`#main-content`), `<header>`, `<main id="main-content">`, and public pages include `<footer>`.
5. **Accessible Forms & Tables:** Consistent `noValidate` with inline per-field errors (`aria-invalid="true"|"false"` + `aria-describedby`), focus moved to the first invalid field or error summary on submit failure, preserving user input; responsive tables retain column names for screen readers on mobile viewports and include a `<caption>`.

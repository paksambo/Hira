# Hira UI/UX Engineering Spec (v0.1)

Khusus untuk implementasi frontend di **Google Antigravity / Next.js 15 / Tailwind / shadcn/ui**.

## 1. Asset Mapping (Folder `/Assets/ui-ux/`)
- `hira-logo-light.svg` -> Navbar light mode & halaman `/pay/[slug]` (height `28px`–`32px`).
- `hira-logo-dark.svg` -> Navbar dark mode.
- `hira-favicon.svg` -> `src/app/icon.svg` (favicon 16px/32px & PWA icon).
- `hira-tokens.css` -> Import di `src/app/globals.css`.

## 2. Dual-Surface Layout Rules
- **Surface A — Web3 Talent Hub (`/opportunities`)**:
  - Container `max-w-5xl`, sticky filter bar (`ALL | TECH | NON-TECH`, `job_type`, search).
  - Card anatomy: Title (`Plus Jakarta Sans` 600), Company + Source badge, Category pill, Compensation (`tabular-money`), External Apply CTA + subtle sidebar CTA ke `/invoices/new`.
- **Surface B — Checkout & Direct Send (`/pay/[slug]`, `/send`)**:
  - Single-column focused card `max-w-[520px]`, zero job-board clutter.
  - Mandatory UI states:
    1. **Milestone Stepper**: `COMPLETED` (Emerald check), `AWAITING_PAYMENT` (Active Obsidian), `LOCKED` (Muted + lock icon).
    2. **Quote Breakdown**: Semua nominal, gas, bridge fee, fee `0.3%`, & `minAmountOut` wajib class `.tabular-money`.
    3. **Quote Expiry Bar**: Countdown 45 detik -> saat `0s`, tombol Pay otomatis `disabled` & muncul CTA `Refresh Quote`.
    4. **Liquidity / Sanctions Block**: Banner `--hira-status-error-bg` dengan alasan spesifik (`priceImpact > 2%` atau `SANCTIONED_ADDRESS`), tombol Pay `disabled`.
    5. **Link-Gated Handover Panel**: Terkunci saat `status !== 'COMPLETED'`; auto-unlock (Emerald border) dengan tombol Copy URL & Copy Password saat `COMPLETED`.
    6. **Non-Custodial Footer**: *"Non-custodial on-chain settlement. Funds move directly to recipient and are final."*

## 3. Accessibility & Responsiveness
- Minimum contrast WCAG AA (`>= 4.5:1` teks normal, `>= 3:1` UI controls).
- Touch target minimum `44x44px` di mobile untuk tombol Connect Wallet, Approve, & Pay.
- Nol em dash (`—`) di microcopy UI; nol istilah *escrow*, *seamless*, *guaranteed*, *wagmi*.

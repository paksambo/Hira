# Specification: Hira — Global Remote Talent & Freelance Workspace (v0.1)

## 1. Goal and Context
- **Problem**:
  1. Freelancer global & perusahaan remote menghadapi 2 hambatan utama: peluang kerja tersebar di banyak tempat, dan pembayaran lintas negara lambat/mahal (3%–5% FX spread) atau rawan salah jaringan saat memakai aset digital.
  2. Pada proyek freelance/bounty, talenta takut karyanya dicomot tanpa dibayar, sementara penghire takut link file berbahaya (malware/phishing) dan ingin memverifikasi hasil sebelum membayar.
- **Value Proposition**:
  - **Hira** adalah **Global Remote Talent & Freelance Workspace** (nol embel-embel jargon "Web3/crypto" di UI) yang menggabungkan kurasi peluang global (External & Native `Bounty` / `Contract`), **Dual-Layer Preview & Link-Gated Handover**, **Cross-Border Auto-Swap Invoicing (`0.3%`)**, dan **Connect Your Agent** (`SKILL.md`).
- **MVP Business Model**: Integrator fee `0.3%` flat per transaksi yang dipotong otomatis saat settlement on-chain.

## 2. User Stories & Core Flows
- **Flow 1 — Unified Auth & Smart Onboarding**: User buka `/auth` (1 halaman, tanpa pemisahan Login/Sign Up) -> lanjut via Wallet EVM atau Google/Email -> jika `onboarding_completed = true` langsung ke `/dashboard`, jika `false` langsung ke `/onboarding` (pilih mode awal `Talent` | `Company`, nama, kontak opsional, default payout) -> `/dashboard`.
- **Flow 2 — Opportunities Discovery (External vs Native)**:
  - *External*: User filter di Asymmetric Bento Feed -> klik `Apply on [Source] ↗`.
  - *Native Bounty*: Company posting Bounty + verifikasi saldo read-only (`Funds Verified`) -> Talent submit **Preview** (auto-watermark di browser) + **Locked Master Link** -> sistem catat `SHA-256` timestamp -> Company review preview -> klik `Select Winner & Pay` -> masuk `/pay/[slug]` -> lunas -> Master Link otomatis terbuka.
  - *Native Contract / Vendor*: Company posting Contract -> Talent kirim proposal + portofolio -> Company klik `Hire & Set Milestones` -> kontak langsung terbuka + Invoice Milestone otomatis dibuat.
- **Flow 3 — Invoice / Payment Link & Direct Send**: Penerima buat invoice (`FULL` atau `MILESTONE` 2–5 termin wajib urut, expiry default 7 hari, Link-Gated Handover terenkripsi) ATAU pengirim pakai `/send` -> bayar di `/pay/[slug]` dari jaringan & stablecoin EVM mana pun -> auto-swap -> settlement -> PDF Receipt + notif Telegram.
- **Flow 4 — Connect Your Agent**: User generate scoped API key & unduh `SKILL.md` -> AI Agent pribadi user dapat mencari peluang, memantau invoice, & membuat draft invoice/proposal secara otomatis (tanpa pernah mengeksekusi transfer dana).

## 3. Functional Requirements
- **FR-01 (Networks & Assets)**: 5 jaringan EVM (**Ethereum, Arbitrum, BSC, Base, Polygon**) + whitelist stablecoin (**USDT, USDC, DAI, IDRX**, & stablecoin IDR terverifikasi lain dengan rute aktif).
- **FR-02 (Create Invoice)**: Field wajib `amount`, `target_chain`, `target_token`, `recipient_address`, `title`, `payment_type` (`FULL` | `MILESTONE`); opsional `description`, `expires_at` (default +7d), & `handover` per termin.
- **FR-03 (Direct Send)**: Pengirim eksekusi transfer + auto-swap langsung di `/send` tanpa invoice sebelumnya.
- **FR-04 (Sanctions Screening)**: Cek `sender_address` & `recipient_address` terhadap daftar sanksi sebelum membuat instruksi transaksi.
- **FR-05 (Live Quote & Expiry)**: Tampilkan input pengirim, gas, routing fee, fee Hira `0.3%`, durasi, & `minAmountOut`. Timer quote 45 detik; wajib refresh jika kedaluwarsa.
- **FR-06 (Sender-Pays-Fees on Invoice)**: Mode Invoice menghitung input agar `minAmountOut` >= nominal tagihan (atau menampilkan selisih eksplisit jika exact-input).
- **FR-07 (Liquidity & Price Impact Gate)**: Slippage default `<= 0.5%` (USD->USD) & `<= 1.0%` (USD<->IDR). Blokir jika `NO_ROUTE` atau *price impact* > 2%.
- **FR-08 (Non-Custodial Execution)**: Persetujuan token dibatasi `exact amount`. Dana langsung dari wallet pengirim ke kontrak router ke wallet penerima.
- **FR-09 (Status Tracking)**: Status real-time (`DRAFT -> AWAITING_PAYMENT -> PROCESSING -> COMPLETED | FAILED | REFUNDED`) + tautan tx hash sumber & tujuan.
- **FR-10 (Receipt & Audit Trail)**: Transaksi `COMPLETED` menghasilkan PDF Receipt on-demand.
- **FR-11 (Idempotency & Lock)**: Termin/invoice `COMPLETED` atau `EXPIRED` terkunci dan tidak dapat dibayar ulang.
- **FR-12 (Unified Auth & Smart Onboarding)**: 1 halaman `/auth` (Wallet EVM + Google/Email wallet terabstraksi). Auto-redirect ke `/dashboard` jika terdaftar, atau `/onboarding` jika baru.
- **FR-13 (Platform Fee & Expiry)**: Fee default `0.3%` flat; expiry default 7 hari.
- **FR-14 (Telegram Notifications)**: Alert status transaksi & pengingat gig via Telegram Bot opsional.
- **FR-15 (Sequential Milestones)**: Mode `MILESTONE` (2–5 termin) **wajib urut**: termin `N` terkunci (`LOCKED`) hingga termin `N-1` berstatus `COMPLETED`.
- **FR-16 (Link-Gated Handover & URL Safety)**: Tautan cloud + password/catatan dienkripsi `AES-256-GCM`, otomatis terbuka saat `COMPLETED`. Semua URL wajib lolos **Cloud Domain Allowlist** & **URL Safety Scan** (anti-malware/phishing).
- **FR-17 (External Opportunity Aggregator)**: Agregasi berkala peluang remote/freelance/bounty lintas negara (`TECH` & `NON_TECH`) dengan dedup & auto-archive > 30 hari.
- **FR-18 (Native Posting: Bounty & Contract)**: Perusahaan dapat memposting peluang langsung di Hira dengan tipe `BOUNTY` atau `CONTRACT`. Untuk `BOUNTY`, tersedia tombol read-only **Proof of Funds** (`Funds Verified` badge) & tampilan **Public Payout Reputation** (`Paid X/Y`).
- **FR-19 (Dual-Layer Submission & Anti-Comot)**: Pada Native `BOUNTY`, talent wajib memisahkan **Preview** (gambar otomatis di-watermark di browser `HIRA PREVIEW • UNPAID` atau link demo) dan **Locked Master Link** (terenkripsi). Setiap submission mencatat `SHA-256` hash + timestamp kepemilikan. Klik `Select Winner & Pay` otomatis membuat invoice `/pay/[slug]` untuk pemenang.
- **FR-20 (Native Contract Proposals)**: Pada Native `CONTRACT`, talent mengirim proposal singkat + link portofolio. Klik `Hire & Set Milestones` membuka kontak langsung (Telegram/Email) dan membuat Invoice Milestone (tanpa chat internal).
- **FR-21 (Connect Your Agent)**: User dapat membuat/mencabut Scoped API Key (`hira_sk_...`) & mengunduh `SKILL.md` agar AI Agent pribadi dapat mencari peluang, cek invoice, serta membuat draft invoice/proposal secara **Read & Draft Only** (nol transfer dana otomatis).

## 4. Acceptance Criteria
- **AC-01 (Unified Auth)**: User baru login di `/auth` -> otomatis masuk `/onboarding`; setelah simpan profil, login berikutnya langsung ke `/dashboard`.
- **AC-02 (Invoice Cross-Chain & Handover)**: Invoice $500 `USDC Base` dibayar dengan `USDT Arbitrum` -> `COMPLETED` -> Handover terbuka, PDF Receipt tersedia, notif Telegram terkirim, tombol bayar terkunci.
- **AC-03 (Sequential Milestone)**: Termin 2 tetap `LOCKED` hingga Termin 1 berstatus `COMPLETED`.
- **AC-04 (Native Bounty Anti-Comot & Safe Link)**: Talent submit gambar preview -> otomatis ber-watermark + hash `SHA-256` tersimpan; link master dari domain tak dikenal/berbahaya ditolak; saat Company klik `Select Winner & Pay` & melunasi `/pay/[slug]`, master link otomatis terbuka.
- **AC-05 (Proof of Funds & Reputation)**: Bounty dengan saldo wallet >= budget menampilkan badge `Funds Verified` tanpa memindahkan dana.
- **AC-06 (Guards)**: Quote expired (45s) -> tombol Pay nonaktif; `priceImpact > 2%` atau `NO_ROUTE` -> diblokir; sanctioned address -> ditolak sebelum sign.
- **AC-07 (Connect Your Agent)**: Agent dengan `hira_sk_...` berhasil memanggil `GET /api/agent/opportunities` & `POST /api/agent/invoices` (mendapat `/pay/[slug]`), dan tidak memiliki endpoint eksekusi transfer dana.

## 5. Non-Goals (Out of Scope v0.1)
- Jaringan non-EVM (Solana, Tron) & Off-ramp rekening bank IDR -> Fase 2.
- Batch payroll & multi-sig approval -> Fase 1.5.
- Real-time chat internal & hosting video/file besar di server platform.
- Custodial wallet / escrow / arbitrase refund sepihak / token volatil.

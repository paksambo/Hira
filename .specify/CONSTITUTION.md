# Constitution: Hira — Global Remote Talent & Freelance Workspace (v0.1)

## 1. Security & Non-Custodial Guardrails
- **100% Non-Custodial**: Platform dilarang menyimpan private key user atau menampung dana di wallet perusahaan. Alur dana wajib: `Wallet Pengirim -> Audited Router Contract -> Wallet Penerima`.
- **No Custom Financial Contracts**: Dilarang menulis smart contract bridge/swap sendiri di MVP. Wajib gunakan router/aggregator pihak ketiga yang teraudit.
- **Exact Approval Only**: Approval ERC-20 wajib dibatasi sesuai nominal transaksi (`exact amount`), dilarang `unlimited approval` (`MAX_UINT256`).
- **Sanctions Screening**: Alamat pengirim & penerima wajib lolos cek sanctions list sebelum calldata transaksi dibuat.
- **Zero Secret Leakage**: Dilarang menyimpan API key, webhook secret, encryption key, atau kredensial di client bundle atau repo Git.
- **Encrypted Handover & Safe Links**: Konten Link-Gated Handover wajib dienkripsi at-rest (`AES-256-GCM`) dan dilarang dikirim ke client sebelum status termin terkait `COMPLETED`. Semua link eksternal wajib lolos **Cloud Domain Allowlist** & **URL Safety Scan** (anti-malware/phishing).
- **Agent Read/Draft-Only Boundary**: Fitur *Connect Your Agent* (`SKILL.md` + `hira_sk_...` API key disimpan hashed `SHA-256`) strictly **Read & Draft Only**. Agent dilarang mengeksekusi transfer dana atau membaca handover terkunci.

## 2. Scope, Positioning & MVP Boundaries
- **Zero "Web3 / Crypto" UI Jargon**: Seluruh copy, navigasi, hero, & checkout user-facing diposisikan sebagai **Global Remote Talent & Freelance Workspace**. Nama aset (`USDC`, `USDT`, `DAI`, `IDRX`) hanya tampil di asset selector & rincian transaksi.
- **EVM-to-EVM Only (MVP)**: 5 chain EVM aktif: **Ethereum, Arbitrum, BSC, Base, Polygon**. **Solana** (non-EVM) & **Off-ramp Rupiah** masuk Fase 2.
- **Whitelisted Stablecoins Only**: Hanya stablecoin terverifikasi melalui contract address resmi per chain: **USDT, USDC, DAI, IDRX** (serta stablecoin IDR terverifikasi lain dengan rute DEX aktif). Dilarang token volatil.
- **Unified Payment & Hiring Flows**: MVP mendukung **Invoice/Payment Link** (Full & Sequential 2–5 Milestones), **Direct Send**, **External Opportunities** (RSS/API/lightweight HTML), **Native Opportunities** (`Bounty` & `Contract/Vendor`), **Unified `/auth` -> `/onboarding`**, & **Connect Your Agent**. Nol real-time chat internal di v0.1.
- **Ethical & Lightweight Ingestion**: Agregasi peluang eksternal wajib memprioritaskan API/RSS publik resmi; dilarang scrape balik login/paywall atau bypass anti-bot; wajib rate-limit, cantumkan sumber asli + tautan langsung, & jalankan di worker $0 (nol headless browser 24/7).

## 3. Financial Integrity, Anti-Comot & UX Transparency
- **No Floating-Point Money**: Semua kalkulasi nominal token & fee wajib memakai integer presisi (`BigInt` / base units), dilarang `Number` floating-point.
- **Liquidity & Price Impact Gate**: Default slippage cap `<= 0.5%` (USD->USD) & `<= 1.0%` (USD<->IDR). Jika rute tidak tersedia (`NO_ROUTE`) atau *price impact* > 2% -> sistem wajib tahan eksekusi & tampilkan peringatan eksplisit.
- **Fee & Output Transparency**: Tampilkan breakdown lengkap sebelum sign (input pengirim, estimasi gas, routing fee, fee Hira `0.3%`, & `minAmountOut`). Mode Invoice default **Sender-Pays-Fees**.
- **Dual-Layer Submission & Proof-of-Authorship**: Untuk Native Bounty, preview wajib terpisah dari master file (gambar preview di-watermark otomatis di browser `HIRA PREVIEW • UNPAID`) + setiap submission dicatat hash `SHA-256` & timestamp kepemilikan.
- **Verifiable State Machine & Idempotency**: Status eksplisit (`DRAFT -> AWAITING_PAYMENT -> PROCESSING -> COMPLETED | FAILED | REFUNDED`) + tx hash sumber/tujuan. Update ke `COMPLETED` wajib idempotent.
- **Non-Custodial Dispute Disclaimer**: UX wajib menyatakan eksplisit bahwa pembayaran bersifat final (bukan escrow) dan tidak dapat di-refund sepihak oleh platform.

## 4. Solo-Builder Engineering Standards
- **Spec-First**: Dilarang menulis kode sebelum `constitution.md`, `spec.md`, `plan.md`, dan `tasks.md` sinkron.
- **Strict Type & Boundary Validation**: Strict typing + validasi skema runtime di semua boundary API, agent endpoints, cron worker, & webhook.
- **Mainnet Smoke Test**: Wajib lolos unit test + uji transaksi real nominal kecil ($1–$5) di mainnet L2 sebelum onboarding user.
- **Near-Zero Burn**: Infrastruktur awal wajib free-tier / pay-as-you-go (fixed cost ~$0/bln).

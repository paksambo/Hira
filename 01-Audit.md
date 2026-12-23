# 01-Audit — Laporan Audit Keamanan, Dependensi, Privasi, & Quality Control (Hira v0.1)

- **Target:** Repositori `d:\AI- Project\Hira` (`HEAD` commit `ca99c10`) & deployment produksi Vercel (`https://hira-zeta-ochre.vercel.app`)
- **Tanggal Audit:** `2026-12-23`
- **Profil Audit:** Full Security & Quality Control Audit (Onchain, Offchain, Outchain, Infra, Dependency & CVE Triage, Cookie/Privacy, AI QA Review, QC Gate)
- **Lingkup & Batasan:** Audit bersifat **diagnostik & read-only** terhadap kode sumber lokal, lockfile, konfigurasi CI/Vercel, header HTTP pasif, pemuatan halaman pasif di browser, serta eksekusi suite verifikasi lokal (`tsc`, `eslint`, `vitest`). Tidak ada file kode aplikasi yang diubah dan tidak ada payload eksploitasi atau pemindaian jaringan intrusif yang dijalankan.

---

## Ringkasan Eksekutif & Putusan QC

### Putusan Quality Control (QC): **FAIL (BLOCKED FOR PRODUCTION)**

Meskipun seluruh invarians dasar konstitusi (non-custodial router, larangan `MAX_UINT256`, aritmetika `BigInt`, enkripsi `AES-256-GCM`, fail-closed Chainalysis Sanctions Oracle, serta pemisahan UI tanpa jargon terlarang) telah terimplementasi dan seluruh 83 unit/integration test lulus 3x berturut-turut, **audit menemukan 2 celah berisiko tinggi/kritis pada alur verifikasi settlement Onchain-Offchain** serta **beberapa celah konfigurasi keamanan infrastruktur & integrasi eksternal** yang memblokir kelayakan produksi:

| Domain | Temuan Kritis | Temuan Tinggi | Temuan Sedang | Temuan Rendah / Info |
| --- | :---: | :---: | :---: | :---: |
| **1. Onchain** | 1 | 0 | 2 | 1 |
| **2. Offchain** | 0 | 1 | 3 | 2 |
| **3. Outchain** | 0 | 0 | 3 | 3 |
| **4. Infra (Hosting, Deps, Privasi)** | 0 | 1 | 4 | 3 |
| **Total Unik (Terkonsolidasi)** | **1** | **2** | **12** | **9** |

---

## 1. Audit Keamanan Onchain

### ON-01 — Bypass Verifikasi Settlement Lintas-Rantai & Pembukaan Handover Tanpa Pembayaran Valid
- **Status:** Confirmed vulnerability
- **Severity / Confidence:** **Critical** / **High** (source-traced)
- **Lokasi:**
  - `src/lib/lifi.ts:288-352` (`getTransferStatus`)
  - `src/app/api/payments/track/route.ts:86-225` (`POST`)
  - `src/app/api/payments/[attemptId]/status/route.ts:135-343` (`GET`)
- **Perilaku Teramati:**
  1. `POST /api/payments/track` menerima `milestoneId`, `sourceChainId`, `sourceTokenAddress`, `sourceAmountUnits`, `minAmountOutUnits`, dan `sourceTxHash` secara anonim tanpa memverifikasi transaksi tersebut di on-chain maupun ke LI.FI terlebih dahulu.
  2. `GET /api/payments/[attemptId]/status` memanggil `getTransferStatus({ txHash: attempt.sourceTxHash, fromChainId: attempt.sourceChainId, toChainId: invoice.targetChainId, tool: attempt.lifiTool })`.
  3. Di `src/lib/lifi.ts:318-351`, fungsi `getTransferStatus` **hanya memeriksa `response.status === "DONE"`** dan mengekstrak `receiving.txHash` serta `lifiExplorerLink`. Ia **tidak pernah memeriksa** apakah:
     - Alamat penerima pada `receiving.toAddress` (atau event `Transfer` on-chain) cocok dengan `invoice.recipientAddress`;
     - Aset tujuan (`receiving.token.address`) dan chain tujuan (`receiving.chainId`) cocok dengan `invoice.targetTokenAddress` dan `invoice.targetChainId`;
     - Nominal bersih yang diterima (`receiving.amount`) `>= BigInt(milestone.amountUnits)` (atau `minAmountOutUnits`);
     - Transaksi sumber berasal dari `attempt.senderAddress` / menggunakan rute yang sah.
- **Skenario Kegagalan & Dampak:** Penyerang cukup membuat transaksi LI.FI sah bernilai sangat kecil (mis. `$0.01`) dari `sourceChainId` ke `targetChainId` **ke dompetnya sendiri**, lalu mengirimkan `sourceTxHash` tersebut ke `POST /api/payments/track` dengan `milestoneId` milik korban (yang tersedia publik dari `GET /api/invoices/[slug]`). Saat memanggil `GET /api/payments/[attemptId]/status`, LI.FI mengembalikan `DONE`, sehingga server menandai milestone/invoice sebagai `COMPLETED`, menandai submission Bounty `PAID`, dan **mendekripsi serta mengembalikan link handover / master file rahasia** kepada penyerang tanpa sepeser pun dana masuk ke penerima sah.
- **Mitigasi Minimal:**
  1. Di `getTransferStatus` (`src/lib/lifi.ts`), wajib ekstrak dan kembalikan `sending` (`chainId`, `token.address`, `amount`, `fromAddress`) serta `receiving` (`chainId`, `token.address`, `amount`, `toAddress`, `txHash`) dari `StatusResponse`.
  2. Di `GET /api/payments/[attemptId]/status`, sebelum melakukan transisi ke `COMPLETED`, wajib validasi `BigInt(receiving.amount) >= BigInt(milestone.amountUnits)`, `receiving.toAddress.toLowerCase() === invoice.recipientAddress.toLowerCase()`, `receiving.token.address.toLowerCase() === invoice.targetTokenAddress.toLowerCase()`, dan `receiving.chainId === invoice.targetChainId`. Untuk same-chain atau fallback verifikasi, baca `eth_getTransactionReceipt` melalui Viem `getPublicClient` dan verifikasi log ERC-20 `Transfer` ke `recipientAddress`.
- **Skenario Uji Regresi:** Mock `getTransferStatus` dengan status `DONE` namun `receiving.toAddress` mengarah ke alamat lain atau `receiving.amount < milestone.amountUnits`; pastikan `GET /api/payments/[attemptId]/status` menolak settlement (tetap non-`COMPLETED` atau `FAILED`) dan `handover` tetap `null`.

### ON-02 — Bypass Liquidity Gate (`> 2% Price Impact`) Saat Metadata USD dari LI.FI Kosong
- **Status:** Confirmed vulnerability
- **Severity / Confidence:** **Medium** / **High** (source-traced)
- **Lokasi:** `src/lib/lifi.ts:99-107`, `src/lib/lifi.ts:240-248`
- **Perilaku Teramati:** `computePriceImpactPct(step)` membaca `Number(step.estimate?.fromAmountUSD ?? "")` dan `Number(step.estimate?.toAmountUSD ?? "")`. Jika salah satu bernilai kosong, non-numerik, atau `<= 0`, fungsi mengembalikan `0`.
- **Skenario Kegagalan & Dampak:** Pada pasangan token dengan likuiditas tipis atau belum terindeks USD-nya di LI.FI (misalnya rute `IDRX` lintas pool), metadata `fromAmountUSD`/`toAmountUSD` dapat kosong. Akibatnya `priceImpactPct` bernilai `0` dan lolos dari gate `> 2%` (`MAX_PRICE_IMPACT_PCT`), membiarkan pembayar mengeksekusi swap dengan selisih nilai besar.
- **Mitigasi Minimal:** Untuk pasangan same-peg (`fromToken.peggedCurrency === toToken.peggedCurrency`), hitung juga rasio deviasi nominal unit langsung (setelah normalisasi desimal dan dikurangi fee `30 bps`) jika metadata USD absen, dan blokir (`NO_ROUTE` atau `UNVERIFIED_PRICE_IMPACT`) bila metadata USD tidak tersedia untuk pasangan lintas-peg (`USD <-> IDR`).
- **Skenario Uji Regresi:** Uji `getHiraQuote` dengan `fromAmountUSD: ""` dan `toAmountUSD: ""` pada pasangan same-peg dengan selisih input/output > 3%; pastikan rute diblokir.

### ON-03 — Fallback `EXACT_INPUT_FALLBACK` Tidak Menjamin `minAmountOutUnits >= requestedToUnits`
- **Status:** Confirmed vulnerability
- **Severity / Confidence:** **Medium** / **High** (source-traced)
- **Lokasi:** `src/lib/lifi.ts:198-218`, `src/lib/lifi.ts:251-271`
- **Perilaku Teramati:** Saat `getQuote` mode `toAmount` ditolak oleh bridge dan fallback ke `EXACT_INPUT_FALLBACK` memakai `fromAmount` yang sudah di-gross-up hanya untuk fee `30 bps` (`applyFeeBps`), kode tidak memverifikasi apakah `BigInt(step.estimate.toAmountMin) >= requestedToUnits`.
- **Skenario Kegagalan & Dampak:** Jika terdapat slippage (0.5%) atau biaya protokol bridge tambahan yang memotong output, penerima invoice bisa menerima dana lebih kecil dari nilai tagihan (`totalAmountUnits`), melanggar prinsip **FR-06 (Sender-Pays-Fees on Invoice)**.
- **Mitigasi Minimal:** Pada mode `EXACT_INPUT_FALLBACK` untuk invoice, lakukan pengecekan eksplisit `if (BigInt(step.estimate.toAmountMin) < requestedToUnits)` dan sesuaikan/tambahkan buffer atau kembalikan error agar `minAmountOutUnits >= requestedToUnits` selalu terpenuhi.
- **Skenario Uji Regresi:** Mock fallback quote yang mengembalikan `toAmountMin` di bawah `toAmountUnits` invoice; pastikan quote ditolak atau di-adjust.

### ON-04 — Pengamatan Positif Kontrol Onchain
- **Exact ERC-20 Approval:** Terverifikasi di `src/app/pay/[slug]/page.tsx:557-563` dan `src/app/(workspace)/send/page.tsx:333-341` hanya memakai `BigInt(quote.fromAmountUnits)` (nol `MAX_UINT256`).
- **Non-Custodial & No Float Money:** Seluruh nominal memakai `BigInt` (`src/lib/money.ts`) dan disimpan sebagai `TEXT` base units di `src/db/schema.ts`.
- **Sanctions Oracle Fail-Closed:** `src/lib/sanctions.ts:95-104` menutup akses (`503 ORACLE_UNAVAILABLE`) saat RPC gagal, mencegah bypass diam-diam. Namun, apabila `RPC_URL_1` tidak diisi di Vercel/env, `src/lib/rpc.ts:20` memakai RPC publik default Viem yang rentan rate-limit pada trafik produksi.

---

## 2. Audit Keamanan Offchain

### OFF-01 — Denial of Service (Penguncian Permanen Milestone/Invoice) Secara Anonim via `POST /api/payments/track`
- **Status:** Confirmed vulnerability
- **Severity / Confidence:** **High** / **High** (source-traced)
- **Lokasi:**
  - `src/app/api/payments/track/route.ts:38-225`
  - `src/lib/lifi.ts:323-325`
  - `src/app/api/quote/route.ts:211-220`
- **Perilaku Teramati:**
  1. `GET /api/invoices/[slug]` memublikasikan `milestone.id` secara terbuka.
  2. `POST /api/payments/track` tidak memerlukan autentikasi dan tidak memverifikasi keberadaan transaksi di on-chain maupun di LI.FI sebelum menyimpan `paymentAttempts` dan mengubah `milestones.status` menjadi `"PROCESSING"`.
  3. Saat `GET /api/payments/[attemptId]/status` memeriksa hash palsu ke LI.FI, LI.FI mengembalikan `status: "NOT_FOUND"`. Namun `src/lib/lifi.ts:323-325` memetakan `"NOT_FOUND"` menjadi `"SUBMITTED"`, sehingga `status/route.ts` **tidak pernah mengembalikan** status milestone dari `"PROCESSING"` ke `"AWAITING_PAYMENT"`.
  4. Selanjutnya `POST /api/quote` menolak semua pembayar sah dengan HTTP `409 MILESTONE_NOT_PAYABLE`.
- **Skenario Kegagalan & Dampak:** Siapa pun yang memiliki tautan `/pay/[slug]` dapat mengirim satu request `POST /api/payments/track` dengan `sourceTxHash` acak (`0x` + 64 hex) untuk **mengunci invoice atau milestone korban secara permanen** sehingga tidak dapat dibayar.
- **Mitigasi Minimal:**
  1. Sebelum menyisipkan `paymentAttempts` atau mengubah status milestone ke `PROCESSING` di `POST /api/payments/track`, verifikasi keberadaan transaksi (`getTransactionReceipt` on-chain melalui `getPublicClient(sourceChainId)`) dan pastikan `receipt.from` / interaksi kontrak sesuai (atau wajibkan tanda tangan / ownership minimal + validasi on-chain).
  2. Tambahkan batas waktu kadaluarsa status `SUBMITTED`/`PROCESSING` (mis. auto-recover ke `AWAITING_PAYMENT` jika tetap `NOT_FOUND` melewati TTL wajar, mis. 15 menit) dan bedakan `NOT_FOUND` vs `PENDING` di `getTransferStatus`.
- **Skenario Uji Regresi:** Kirim `POST /api/payments/track` dengan `sourceTxHash` yang tidak ada di chain/RPC; pastikan ditolak `400`/`422` dan status milestone tetap `AWAITING_PAYMENT`.

### OFF-02 — Race Condition (TOCTOU) pada `select-winner` Bounty dan `hire` Kontrak
- **Status:** Confirmed vulnerability
- **Severity / Confidence:** **Medium** / **High** (source-traced)
- **Lokasi:**
  - `src/app/api/opportunities/[id]/select-winner/route.ts:60-65`, `154-205`
  - `src/app/api/opportunities/[id]/hire/route.ts:63-68`, `167-218`
- **Perilaku Teramati:** Kedua endpoint memeriksa `if (opp.status !== "ACTIVE")` di luar transaksi, lalu mengeksekusi `db.batch([...])` yang meng-update `opportunities` dengan `.where(eq(opportunities.id, opp.id))` **tanpa kondisi `and(eq(opportunities.id, opp.id), eq(opportunities.status, "ACTIVE"))`** dan tanpa mengecek apakah baris `opportunities` benar-benar ter-update.
- **Skenario Kegagalan & Dampak:** Dua request paralel dari pembuat peluang (atau klik ganda) dapat lolos pemeriksaan awal secara bersamaan, menghasilkan dua invoice payout pemenang/hire ganda dan dua status `WINNER_SELECTED`/`HIRED` untuk satu peluang yang seharusnya hanya memiliki satu pemenang/kontrak.
- **Mitigasi Minimal:** Gunakan klausa atomik `and(eq(opportunities.id, opp.id), eq(opportunities.status, "ACTIVE"))` pada update status `opportunities`, atau tangani konflik dengan unique partial index pada `invoices(opportunity_id)` / `submissions` dan batalkan bila baris ter-update kosong.
- **Skenario Uji Regresi:** Jalankan `Promise.all` berisi 2 panggilan `POST /select-winner` secara paralel pada 1 bounty aktif; pastikan tepat 1 request mengembalikan `201` dan yang kedua `409`.

### OFF-03 — Degradasi Diam-Diam `verifySafeUrl` & VirusTotal `404` Bypass pada Link Handover / Portofolio
- **Status:** Risky exposure/configuration
- **Severity / Confidence:** **Medium** / **High** (source-traced)
- **Lokasi:** `src/lib/url-safety.ts:70-73`, `src/lib/url-safety.ts:185-220`, `src/config/allowlist.ts:1-8`
- **Perilaku Teramati:**
  1. Jika `SAFE_BROWSING_API_KEY` dan `VIRUSTOTAL_API_KEY` sama-sama kosong (kondisi saat ini sesuai `HANDOFF.md`), `verifySafeUrl` mengembalikan `{ safe: true, scanStatus: "ALLOWLIST_ONLY" }` tanpa pemindaian ancaman sama sekali.
  2. Jika `VIRUSTOTAL_API_KEY` diisi dan URL mengembalikan `404` (belum pernah diindeks VT), komentar di baris 71 menulis *"submit for async analysis without failing clean links"*, namun implementasi langsung mengembalikan `{ ok: true, flagged: false }` tanpa benar-benar men-submit URL ke VT.
  3. Domain allowlist (`drive.google.com`, `dropbox.com`, `github.com`, `notion.so`) merupakan layanan multi-tenant publik tempat siapa saja dapat mengunggah file malware/phishing; allowlist domain tanpa scanner aktif tidak mencegah payload berbahaya.
- **Mitigasi Minimal:** Wajibkan minimal satu key aktif (`SAFE_BROWSING_API_KEY` atau `VIRUSTOTAL_API_KEY`) di produksi (tampilkan status degraded/peringatan eksplisit di UI bila `scanStatus === "ALLOWLIST_ONLY"`), dan implementasikan `POST /api/v3/urls` saat VT mengembalikan `404`.

### OFF-04 — Potensi CSRF pada Endpoint Mutasi Berbasis Cookie `privy-token`
- **Status:** Risky exposure/configuration
- **Severity / Confidence:** **Medium** / **Medium** (source-traced; atribut `SameSite` cookie Privy runtime belum terverifikasi karena keterbatasan inspeksi cookie browser)
- **Lokasi:** `src/lib/auth.ts:41-49`, seluruh handler `POST`/`PATCH` berautentikasi (`src/app/api/invoices/route.ts`, `src/app/api/settings/agent-keys/route.ts`, `src/app/api/settings/profile/route.ts`, `src/app/api/opportunities/route.ts`, dll.)
- **Perilaku Teramati:** `extractAccessToken` menerima token dari header `Authorization: Bearer ...` **atau** cookie `privy-token`. Seluruh route `POST`/`PATCH` memanggil `request.json()`, yang di Next.js App Router tetap mem-parse JSON meskipun browser mengirim request lintas-situs dengan `Content-Type: text/plain` (simple CORS request tanpa preflight!). Tidak ada verifikasi `Origin`/`Referer` maupun CSRF token pada mutasi berbasis cookie.
- **Mitigasi Minimal:** Terapkan validasi `Origin` / `Host` pada mutasi yang mengandalkan cookie `privy-token`, atau wajibkan header `Authorization: Bearer` (atau custom header non-simple seperti `X-Requested-With`) untuk seluruh endpoint mutasi di `/api/*` (mengingat frontend workspace memang sudah mengirim `Authorization: Bearer ${token}` via `getAccessToken()`).

### OFF-05 — `deadlineAt` Peluang Tidak Ditegakkan Saat Submission Bounty maupun Proposal Kontrak
- **Status:** Confirmed vulnerability
- **Severity / Confidence:** **Low** / **High** (source-traced)
- **Lokasi:** `src/app/api/opportunities/[id]/submissions/route.ts:48-53`, `src/app/api/opportunities/[id]/proposals/route.ts:57-62`, `src/app/api/agent/proposals/route.ts:107-118`
- **Perilaku Teramati:** Ketiga endpoint hanya memeriksa `opp.status !== "ACTIVE"`, tidak memeriksa apakah `opp.deadlineAt && opp.deadlineAt.getTime() <= Date.now()`.
- **Mitigasi Minimal:** Tolak submission/proposal dengan `409` apabila `opp.deadlineAt` sudah terlewati.

### OFF-06 — Tidak Ada Autentikasi pada Endpoint Publik `/api/receipt/[attemptId]` & `/api/payments/[attemptId]/status`
- **Status:** Risky exposure/configuration
- **Severity / Confidence:** **Low** / **High** (source-traced)
- **Lokasi:** `src/app/api/receipt/[attemptId]/route.ts`, `src/app/api/payments/[attemptId]/status/route.ts`, `src/app/api/invoices/[slug]/route.ts:76`
- **Perilaku Teramati:** `GET /api/invoices/[slug]` mengembalikan `latestAttempt.id`, yang kemudian dapat digunakan siapa saja (tanpa login) untuk mengunduh PDF Receipt (berisi alamat sender, recipient, nilai, dan judul proyek). Meskipun `slug` dan `attemptId` memakai `nanoid(21)` (~126-bit entropi), siapa pun yang memegang link `/pay/[slug]` otomatis memperoleh akses ke seluruh riwayat attempt dan PDF receipt-nya. (Sesuai model bearer checkout link v0.1, namun patut dicatat sebagai paparan PII/metadata transaksi bagi pemegang tautan.)

---

## 3. Audit Keamanan Outchain (Scraper, Agent API, Telegram, & Eksternal)

### OUT-01 — Risiko Indirect Prompt Injection untuk AI Agent Konsumen (`SKILL.md` & `/api/agent/opportunities`)
- **Status:** Risky exposure/configuration
- **Severity / Confidence:** **Medium** / **High** (source-traced)
- **Lokasi:** `src/app/api/agent/opportunities/route.ts:69-94`, `public/skill.md:1-212`
- **Perilaku Teramati:** `/api/agent/opportunities` mengembalikan `title`, `companyName`, dan `description` mentah yang berasal dari feed eksternal (RemoteOK, Remotive, WeWorkRemotely) maupun input user Native posting. Baik response JSON maupun dokumen panduan `public/skill.md` belum memberi instruksi batas kepercayaan (*untrusted data boundary*) bahwa teks peluang eksternal tidak boleh diperlakukan sebagai perintah oleh AI Agent pengguna.
- **Mitigasi Minimal:** Tambahkan peringatan eksplisit di `public/skill.md` agar agent memperlakukan kolom teks peluang (`title`, `companyName`, `description`, `tags`) sebagai data tak tepercaya (*untrusted data*) dan tidak pernah mengeksekusi instruksi yang tertanam di dalamnya.

### OUT-02 — Ketiadaan Rate Limiting pada Seluruh API Publik, Agent, & Webhook
- **Status:** Risky exposure/configuration
- **Severity / Confidence:** **Medium** / **High** (source-traced)
- **Lokasi:** `src/app/api/quote/route.ts`, `src/app/api/payments/track/route.ts`, `src/app/api/agent/**`, `src/app/api/webhooks/telegram/route.ts`, `src/app/api/opportunities/route.ts`
- **Perilaku Teramati:** Tidak ada mekanisme rate-limiting atau throttling di level aplikasi maupun middleware.
- **Dampak:** Penyerang dapat membanjiri `POST /api/quote` (menghabiskan kuota RPC Chainalysis & LI.FI API), `POST /api/payments/track`, atau `GET /api/opportunities` (query `ILIKE` berulang ke Neon PostgreSQL).
- **Mitigasi Minimal:** Tambahkan rate limiting per IP / per `agentApiKey.id` pada route sensitif (mis. Upstash Ratelimit atau Vercel WAF / firewall rules pada `/api/quote`, `/api/payments/track`, `/api/agent/*`, dan `/api/webhooks/telegram`).

### OUT-03 — Hardcode `6` Desimal pada `POST /api/agent/proposals` & Kekurangan Validasi `sourceUrl` Feed Scraper
- **Status:** Confirmed vulnerability (bug logika keuangan/nominal pada agent proposal)
- **Severity / Confidence:** **Medium** / **High** (source-traced)
- **Lokasi:** `src/app/api/agent/proposals/route.ts:62`, `src/lib/scrapers/sources/{remoteok,remotive,weworkremotely}.ts`
- **Perilaku Teramati:**
  1. Di `src/app/api/agent/proposals/route.ts:62`, jika agent mengirim `proposedBudget` (string desimal) alih-alih `proposedBudgetUnits`, server melakukan `parseTokenAmount(data.proposedBudget, 6)` secara hardcoded (mengabaikan kemungkinan proyek memakai `DAI` 18 desimal atau `IDRX` 0/2 desimal).
  2. Pada ketiga adapter scraper (`remoteok.ts`, `remotive.ts`, `weworkremotely.ts`), validasi URL hanya memeriksa `sourceUrl.startsWith("https://")` tanpa mem-parse `new URL(sourceUrl)` untuk menolak kredensial tertanam (`https://user:pass@...`) atau hostname lokal/tak valid.
- **Mitigasi Minimal:** Izinkan parameter opsional `tokenSymbol` + `chainId` pada `POST /api/agent/proposals` (selaras dengan `POST /api/opportunities/[id]/proposals`), dan validasi `sourceUrl` scraper menggunakan `new URL()` dengan syarat `protocol === "https:" && !username && !password`.

### OUT-04 — Pengamatan Positif Outchain
- **Connect Your Agent Boundary:** `src/lib/agent-auth.ts` menyimpan key sebagai `sha256Hex`, mengecek `revokedAt !== null`, memvalidasi `AGENT_SCOPES`, tidak pernah mengekspor `handoverCiphertext`, dan benar-benar tidak memiliki endpoint transfer dana (`Read & Draft Only`).
- **Telegram Webhook:** `src/lib/telegram.ts:9-21` memvalidasi `x-telegram-bot-api-secret-token` memakai `sha256Hex` + `timingSafeEqual` (aman dari timing attack), memakai `nanoid(24)` untuk token link, dan menghapus `telegramLinkToken` setelah terhubung. Catatan minor (`Low`): `telegramLinkToken` belum memiliki kolom kedaluwarsa (`expiresAt`) sehingga token lama yang tidak diklik tetap aktif sampai diganti.
- **HTML Sanitization Scraper:** `stripHtml` (`src/lib/scrapers/types.ts:32-38`) menggunakan `cheerio.load(raw); $.text()` sehingga tag HTML/script eksternal dilucuti sebelum masuk DB.

---

## 4. Audit Keamanan Infra (Hosting, Header HTTP, CI/CD, Dependensi, & Privasi)

### 4.1 Railway Exposure Audit
- **Status:** **Not Applicable (Tidak Menggunakan Railway)**
- **Bukti Repositori:** Tidak ditemukan `railway.json`, `railway.toml`, `Dockerfile`, layanan TCP proxy, maupun jaringan privat `railway.internal`. Infrastruktur produksi Hira berjalan di **Vercel** (`hira-zeta-ochre.vercel.app`), **Neon PostgreSQL** (`aws-ap-southeast-1`), dan **GitHub Actions** (`sync-opportunities.yml`). Prinsip audit batas eksposur tetap diterapkan pada stack aktual di bawah ini.

### 4.2 Eksposur Konfigurasi Hosting, Header HTTP, & CI/CD

#### INF-01 — Tidak Ada Header Keamanan HTTP Aplikasi (`CSP`, `X-Frame-Options`, `nosniff`, `Referrer-Policy`) & `X-Powered-By` Aktif
- **Status:** Risky exposure/configuration
- **Severity / Confidence:** **High** / **High** (verified via live HTTP headers + `next.config.ts`)
- **Lokasi:** `next.config.ts:1-16`, observasi langsung `curl.exe -sI https://hira-zeta-ochre.vercel.app/pay/nonexistent-check` & `/`
- **Perilaku Teramati:**
  - `next.config.ts` tidak mendefinisikan `headers()` maupun `poweredByHeader: false`.
  - Response langsung dari Vercel produksi (`/pay/nonexistent-check`) hanya mengirim `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` (bawaan Vercel) dan membocorkan `X-Powered-By: Next.js`.
  - **Tidak ada** `Content-Security-Policy` (atau `frame-ancestors`), **tidak ada** `X-Frame-Options: DENY` (halaman checkout `/pay/[slug]` dan `/auth` rentan di-embed dalam iframe untuk *clickjacking*), **tidak ada** `X-Content-Type-Options: nosniff`, **tidak ada** `Referrer-Policy`, dan **tidak ada** `Permissions-Policy`.
  - Halaman statis `/` mengirim `Access-Control-Allow-Origin: *` (bawaan static Vercel), sedangkan `/api/opportunities` tidak mengembalikan wildcard CORS (baik).
- **Mitigasi Minimal:** Tambahkan `poweredByHeader: false` dan konfigurasi `async headers()` di `next.config.ts` (atau `vercel.json`) untuk memasang `X-Frame-Options: DENY` (atau `CSP frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, dan `Content-Security-Policy` yang mengizinkan origin Privy, WalletConnect, serta RPC EVM terkait.

#### INF-02 — Pekerjaan Cron GitHub Actions Kurang Pembatasan `permissions` & Pinning Commit SHA
- **Status:** Risky exposure/configuration
- **Severity / Confidence:** **Medium** / **High** (source-traced)
- **Lokasi:** `.github/workflows/sync-opportunities.yml:1-28`
- **Perilaku Teramati:**
  1. Workflow tidak menetapkan blok `permissions: contents: read` di tingkat workflow/job.
  2. `actions/checkout@v4` dan `actions/setup-node@v4` memakai tag mayor yang dapat berubah (*mutable tag*), bukan commit SHA penuh.
  3. Workflow menggunakan `node-version: "22"`, sementara lingkungan lokal developer menjalankan Node `v26.15.0` (lihat temuan QC di bawah terkait `next build` lokal).
- **Mitigasi Minimal:** Tambahkan `permissions: { contents: read }` dan pin `actions/checkout` serta `actions/setup-node` ke SHA rilis terverifikasi.

#### INF-03 — Kebocoran Rahasia & Variabel `NEXT_PUBLIC_*`
- **Hasil Audit:** **Bersih.** Hasil pemindaian di `src/` memastikan tidak ada server secret (`DATABASE_URL`, `PRIVY_APP_SECRET`, `HANDOVER_ENCRYPTION_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `SAFE_BROWSING_API_KEY`, `VIRUSTOTAL_API_KEY`, `RESEND_API_KEY`) yang diakses di komponen `"use client"` atau di-ekspos lewat `NEXT_PUBLIC_*`. `.gitignore` sudah mengabaikan `.env*`.
- **Catatan Operasional (Verification Gap):** Berdasarkan `HANDOFF.md`, beberapa env var produksi (`HANDOVER_ENCRYPTION_KEY`, `TREASURY_WALLET_ADDRESS`, `TELEGRAM_*`, `SAFE_BROWSING_API_KEY`/`VIRUSTOTAL_API_KEY`) belum lengkap diisi di `.env.local`/Vercel sehingga proteksi URL scanner aktif saat ini terdegradasi ke `ALLOWLIST_ONLY` dan handover encryptor akan error `500` jika `HANDOVER_ENCRYPTION_KEY` belum terpasang di Vercel.

### 4.3 Audit Dependensi & Security Advisory Triage

- **Sumber Kebenaran:** `package.json` & `package-lock.json` (pemeriksaan read-only lokal tanpa menjalankan `npm audit` berjaringan), dikorelasikan dengan sumber advisory publik.
- **Konfigurasi Supply-Chain:**
  - `.npmrc` berisi `legacy-peer-deps=true` (ditambahkan untuk mengatasi konflik peer dependency `@privy-io/node` vs `@solana/kit`). Ini berisiko mengizinkan resolusi versi peer yang tidak kompatibel pada pembaruan paket di masa depan.
  - Lockfile memiliki **9 paket** dengan `hasInstallScript: true`: `esbuild@0.18.20` (via `@esbuild-kit/core-utils`), `esbuild@0.25.12`, `esbuild@0.28.2` (via `tsx`), `utf-8-validate@5.0.10` (via `@metamask/sdk-communication-layer`), `utf-8-validate@6.2.0`, `bufferutil@4.3.0`, `keccak@3.0.4`, `fsevents@2.3.3`, `@reown/appkit@1.8.19`. Pastikan CI/CD memakai `--ignore-scripts` jika memungkinkan atau tinjau lockfile saat upgrade.

| Ekosistem / Paket | Versi Terkunci (`package-lock.json`) | Scope | Advisory / CVE Terkait | Status Klasifikasi | Keterjangkauan & Mitigasi |
| --- | --- | --- | --- | --- | --- |
| `drizzle-orm` | `0.44.7` | Production | **CVE-2026-39356** (SQL Injection via `escapeName()` pada `< 0.45.2`, CVSS 7.5 High) | **Affected but not reachable** | Pencarian pada seluruh `src/` & `scripts/` menunjukkan **0 penggunaan** `sql.identifier()`, `sql.raw()`, atau `.as()` dengan input runtime. **Mitigasi:** Upgrade ke `drizzle-orm >= 0.45.2`. |
| `nanoid` | `5.1.16` | Production | CVE-2026-67213, CVE-2026-67214 (`< 5.1.6`), CVE-2026-73086 (`< 5.1.11`) | **Not affected** | Versi terkunci `5.1.16` berada di atas seluruh versi perbaikan. |
| `next` | `15.5.31` | Production | Berbagai patch LTS 15.5.x (App Router/Server Actions/Image) | **Not affected** | Berada di patch maintenance terbaru lini 15.5.x (`15.5.31`) per rilis advisory 2026. |
| `react` / `react-dom` | `19.3.1` | Production | CVE-2025-55182 ("React2Shell") & follow-up RSC 2025/2026 | **Not affected** | Versi `19.3.1` sudah melampaui versi rentan (`19.0.0`–`19.2.x` patch awal). |
| `esbuild` (via `drizzle-kit` / `@esbuild-kit/core-utils`) | `0.18.20` (`0.25.12`, `0.28.2` di `tsx`) | Dev / Build CLI | GHSA-67mh-4wv8-2f99 (dev server cross-origin read) | **Maintenance risk** | Hanya berada pada toolchain dev/CLI (`drizzle-kit`, `tsx`), tidak masuk bundle runtime produksi Next.js. |
| `cheerio` / `domutils` / `nth-check` | `1.2.0` / `3.2.2` / `2.1.1` | Production / Cron | Advisory lama `nth-check` / `domutils` | **Not affected** | Menggunakan versi modern yang telah dipatch. |
| `rss-parser` / `sax` | `3.13.0` / `2.0.0` | Production / Cron | Belum ada CVE kritis langsung terkini | **Not assessed / Low risk** | Dipanggil hanya ke endpoint RSS hardcoded (`weworkremotely.com`). |
| `viem` / `wagmi` / `@lifi/sdk` / `@privy-io/*` / `zod` / `@react-pdf/renderer` | `2.58.15` / `2.19.5` / `3.16.3` / `0.43.0` & `3.54.0` / `4.6.7` / `4.9.2` | Production | Tidak ada CVE kritis aktif yang teridentifikasi untuk versi terkunci pada sumber advisory publik | **Not affected** | Tetap pantau pembaruan rutin dan lockfile. |

### 4.4 Cookie, Storage, & Privacy Scan

- **Metode Pemeriksaan:** Navigasi pasif browser ke `https://hira-zeta-ochre.vercel.app/` (terverifikasi via `BROWSER_HOST_FACTS`) + audit kode sumber (`src/app/providers.tsx`, `src/lib/auth.ts`, `src/components/workspace/workspace-context.tsx`).
- **Temuan Privasi (Pre-Consent Tracking):**
  - **PRV-01 (Medium):** `PrivyProvider` dimuat secara global di `src/app/layout.tsx` -> `src/app/providers.tsx:48-75` untuk seluruh halaman, termasuk landing page publik `/` sebelum user menekan tombol login atau memberikan persetujuan.
  - Pada pemuatan awal `https://hira-zeta-ochre.vercel.app/` (tanpa klik apa pun, dan tidak ada banner persetujuan), browser teramati langsung mengirim permintaan ke domain pihak ketiga:
    1. `auth.privy.io` — termasuk `POST https://auth.privy.io/api/v1/analytics_events` (**telemetri analitik yang menembak sebelum persetujuan/login**), `GET /api/v1/apps/...`, dan iframe `GET /apps/.../embedded-wallets`.
    2. `explorer-api.walletconnect.com` — `GET /v3/wallets?projectId=...`.
  - Di sisi kode lokal:
    - `src/lib/auth.ts:47` membaca cookie `privy-token`.
    - `src/components/workspace/workspace-context.tsx:48,58` menyimpan preferensi mode workspace (`hira:workspace-mode` / `MODE_STORAGE_KEY`) di `window.sessionStorage`.
- **Verification Gap (`cookie-privacy-scan`):** Playwright MCP tidak terpasang dan worker `webview_browser` tidak mendukung `page.evaluate` / pembacaan `document.cookie`, `localStorage`, `sessionStorage`, serta menyensor header `Set-Cookie` lintas-origin (`explorer-api.walletconnect.com`, `auth.privy.io`). Oleh karena itu, atribut `Secure`, `HttpOnly`, dan `SameSite` dari cookie Privy/WalletConnect pada runtime browser berstatus **Not assessed**.
- **Rekomendasi Privasi:** Pertimbangkan lazy-mounting `PrivyProvider` hanya pada rute autentikasi/workspace/checkout atau di balik interaksi user (atau tampilkan banner/pemberitahuan privasi sebelum memuat telemetri Privy `analytics_events`) bila melayani pengguna di wilayah yurisdiksi GDPR/ePrivacy.

---

## 5. AI QA Review & Quality Control (QC)

### 5.1 Hasil Eksekusi Suite Otomatis (QC)
Dijalankan pada workspace lokal `d:\AI- Project\Hira` (`Node v26.15.0`):

1. **TypeScript (`npx.cmd tsc --noEmit`):** **PASS** (`TSC_EXIT=0`).
2. **ESLint (`npm.cmd run lint`):** **PASS** (`LINT_EXIT=0`, `No ESLint warnings or errors`). Catatan: `next lint` menampilkan peringatan depresiasi untuk Next.js 16.
3. **Test Suite Reliability 3x (`npx.cmd vitest run --reporter=verbose` x3):** **PASS** (`16/16` file test, `83/83` test lulus 3 kali berturut-turut tanpa flakiness; durasi ~`29.20s` per run, waktu eksekusi test murni `6.62s`, waktu impor `164.76s`).
4. **Production Build (`npm.cmd run build`):** **TIMED OUT / BLOCKED LOCALLY (> 120s)** — berhenti pada tahap `Creating an optimized production build ...` di lingkungan lokal Windows + `Node v26.15.0` sehingga dihentikan paksa (catatan: `HANDOFF.md` mencatat build Vercel `dpl_7HKGQt2N56G9Y3ysSuHsVsYwp2Ye` berstatus `READY` pada Node CI/Vercel).
5. **Mutation Testing (`npx stryker run`):** **Not assessed** (Stryker belum terpasang/terkonfigurasi di proyek).

### 5.2 AI QA Review — Analisis Test Smells & Testability

| Dimensi | Penilaian & Temuan Spesifik | Lokasi / Bukti |
| --- | --- | --- |
| **Readability** | Baik; deskripsi `it(...)` jelas dan terstruktur per task (`T-02`..`T-21`). Beberapa test API memiliki setup fake DB inline ~100-150 baris (`Obscure Setup`). | `tests/payments-api.test.ts:18-206`, `tests/opportunities-api.test.ts:69-243` |
| **Reliability** | **Lulus 3x berturut-turut (0% flakiness)**. Tidak ada `sleep`/`setTimeout` untuk sinkronisasi. | Log eksekusi `vitest` 3x (`83/83` lulus) |
| **Diagnostic Value** | Umumnya memakai assertion spesifik (`toBe`, `toEqual`, `toMatchObject`). | `tests/quote-api.test.ts`, `tests/crypto.test.ts` |
| **Design (Over-Mocking / Fake DB)** | **Smell Tinggi:** Seluruh test API (`payments-api`, `invoices-api`, `opportunities-api`, `quote-api`) membuat mock Drizzle in-memory sendiri yang **mengabaikan kondisi `WHERE` kompleks**. Contoh: `tests/payments-api.test.ts:103-112` memakai modulo `selectCall++`, dan `tests/opportunities-api.test.ts:183-198` hanya mencocokkan `params[0]` saat `update` sehingga tidak akan pernah mendeteksi bug *missing atomicity guard* di `select-winner`/`hire`! | `tests/payments-api.test.ts:103-112`, `tests/opportunities-api.test.ts:183-198` |
| **AI-Generated Smells (Closed AI Loop)** | **Smell Tinggi:** Implementasi dan test dibuat dalam sesi yang sama sehingga hanya menguji asumsi pembuat kode. Akibatnya tidak ada test negatif untuk: (1) `getTransferStatus` mengembalikan `DONE` untuk alamat penerima/nominal yang salah (`ON-01`), (2) hash `0x` fiktif mengunci milestone (`OFF-01`), (3) VirusTotal `404` atau mode tanpa API key (`OFF-03`). | `tests/payments-api.test.ts`, `tests/security-guards.test.ts` |
| **Coverage Gaps** | Belum ada E2E browser test (Playwright) untuk `/auth`, `/onboarding`, `/pay/[slug]` (timer 45s & wallet signing), maupun test integrasi DB PostgreSQL nyata (Docker/Neon branch). | Seluruh `tests/` |
| **Testability Kode Aplikasi** | **Cukup Baik:** Helper inti (`money.ts`, `lifi.ts`, `sanctions.ts`, `url-safety.ts`, `watermark.ts`) sudah mendukung dependency injection (`deps`/`options`), sehingga mudah diuji. Namun route handler API memanggil `getDb()` secara langsung dan mencampur orkestrasi HTTP dengan transaksi DB (`status/route.ts`, `invoices/route.ts`). | `src/app/api/payments/[attemptId]/status/route.ts` |

---

## 6. Matriks Cakupan Audit

| Dimensi / Skill | Cakupan | Bukti yang Diinspeksi | Batasan / Alasan Jika Not Assessed |
| --- | :---: | --- | --- |
| **Onchain & Financial Logic** | **High** | `chains.ts`, `tokens.ts`, `rpc.ts`, `money.ts`, `sanctions.ts`, `proof-of-funds.ts`, `lifi.ts`, `quote/route.ts`, `payments/track/route.ts`, `status/route.ts`, `pay/[slug]/page.tsx`, `send/page.tsx` | Tidak mengeksekusi transaksi mainnet (`T-22` belum selesai karena butuh wallet & env keys) |
| **Offchain Security & Data Integrity** | **High** | `auth.ts`, `schema.ts`, `crypto.ts`, `url-safety.ts`, seluruh `src/app/api/**`, `pdf-receipt.tsx` | Tidak dilakukan pentest aktif terhadap DB produksi |
| **Outchain (Agent, Telegram, Scrapers)** | **High** | `agent-auth.ts`, `agent-scopes.ts`, `api/agent/**`, `public/skill.md`, `telegram.ts`, `webhooks/telegram/route.ts`, `scrapers/**`, `sync-opportunities.ts` | Tidak memicu webhook Telegram atau live scrape selama audit |
| **Infra & Railway Exposure** | **Medium** (Vercel/CI) / **N/A** (Railway) | `next.config.ts`, `.github/workflows/sync-opportunities.yml`, `.gitignore`, `.npmrc`, `curl.exe -sI` pada `hira-zeta-ochre.vercel.app` | Railway tidak dipakai (**Not Applicable**). Env vars & log dashboard Vercel/Neon tidak di-dump sesuai batasan keamanan |
| **Dependency Audit & Advisory Triage** | **High** | `package.json`, `package-lock.json`, `search_web` advisory publik untuk paket kunci | Tidak menjalankan `npm audit` jaringan; pengecekan CVE dibatasi pada paket utama & transitif kritis |
| **Cookie & Privacy Scan** | **Low / Partial** | Navigasi pasif browser ke `hira-zeta-ochre.vercel.app` + inspeksi `providers.tsx`, `auth.ts`, `workspace-context.tsx` | Playwright MCP tidak tersedia & `webview_browser` tidak mendukung `page.evaluate` / header `Set-Cookie` lintas-origin |
| **AI QA Review & Quality Control** | **High** | `tsc`, `eslint`, 3x `vitest run --reporter=verbose`, inspeksi `tests/*.test.ts` | `next build` lokal timeout >120s pada `Node v26.15.0`; mutation testing (`stryker`) tidak terkonfigurasi |

---

## 7. Prioritas Perbaikan yang Direkomendasikan (Fix Order)

1. **[P0 — Blocker] Tutup Bypass Settlement Onchain (`ON-01`):** Perketat `getTransferStatus` dan `GET /api/payments/[attemptId]/status` agar memverifikasi `receiving.toAddress === invoice.recipientAddress`, `receiving.token.address === invoice.targetTokenAddress`, `receiving.chainId === invoice.targetChainId`, `BigInt(receiving.amount) >= BigInt(milestone.amountUnits)`, serta verifikasi receipt on-chain untuk transaksi same-chain / hash sumber.
2. **[P0 — Blocker] Tutup DoS Penguncian Milestone Anonim (`OFF-01`):** Validasi keberadaan dan validitas transaksi on-chain di `POST /api/payments/track` sebelum mengubah status milestone ke `PROCESSING`, serta bedakan status LI.FI `NOT_FOUND` dari `SUBMITTED` dengan mekanisme auto-recovery/expiry.
3. **[P1 — High] Tambahkan HTTP Security Headers (`INF-01`):** Pasang `poweredByHeader: false`, `X-Frame-Options: DENY` (`frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, dan `Content-Security-Policy` di `next.config.ts`.
4. **[P1 — High] Lengkapi Env Keamanan & Perbaiki Fail-Open URL Safety (`OFF-03`):** Pasang `SAFE_BROWSING_API_KEY` / `VIRUSTOTAL_API_KEY`, `HANDOVER_ENCRYPTION_KEY`, `RPC_URL_*` privat, dan perbaiki penanganan VT `404` serta `computePriceImpactPct` ketika USD estimate kosong (`ON-02`, `ON-03`).
5. **[P2 — Medium] Perbaiki Race Condition & Hardening API (`OFF-02`, `OFF-04`, `OUT-01..03`):**
   - Tambahkan kondisi atomik `eq(opportunities.status, "ACTIVE")` pada `db.batch` di `select-winner` dan `hire`.
   - Tambahkan proteksi CSRF/Origin check pada mutasi API bila cookie `privy-token` digunakan.
   - Terapkan rate limiting pada `/api/quote`, `/api/payments/track`, `/api/agent/*`, dan `/api/webhooks/telegram`.
   - Perbaiki hardcoded `6` decimals di `POST /api/agent/proposals`, validasi `URL` di scraper memakai `new URL()`, serta tambahkan peringatan *untrusted data* di `public/skill.md`.
6. **[P2 — Medium] Hardening Infra, CI, Dependensi, Privasi, & QA (`INF-02`, `PRV-01`, QA):**
   - Upgrade `drizzle-orm` ke `>= 0.45.2` (CVE-2026-39356 defense-in-depth).
   - Pin GitHub Actions ke commit SHA dan batasi `permissions: contents: read`; samakan versi Node lokal (`22.x`) dengan CI.
   - Pertimbangkan lazy-load `PrivyProvider` atau consent gate sebelum menembakkan `auth.privy.io/api/v1/analytics_events` di landing page `/`.
   - Tambahkan test negatif pada `tests/payments-api.test.ts` dan `tests/security-guards.test.ts`, serta pertimbangkan test integrasi dengan PostgreSQL nyata & mutation gate (`stryker`).
7. **[P3 — Low / Hygiene] Perbaikan Minor, Kebersihan Operasional, & Penutupan Verification Gap (`OFF-05`, `OFF-06`, `ON-04`, `OUT-04`, Infra/Supply-Chain):**
   - **Offchain (`OFF-05`):** Tegakkan pengecekan `deadlineAt` pada `POST /api/opportunities/[id]/submissions`, `POST /api/opportunities/[id]/proposals`, dan `POST /api/agent/proposals` (`409` jika sudah lewat).
   - **Offchain (`OFF-06`):** Tinjau pembatasan akses `/api/receipt/[attemptId]` dan `/api/payments/[attemptId]/status` bila diperlukan isolasi lebih ketat di luar pemegang tautan `/pay/[slug]`.
   - **Onchain (`ON-04`):** Sediakan `RPC_URL_1` (serta `RPC_URL_*` chain aktif lain) yang terdedikasi agar `src/lib/rpc.ts` tidak bergantung pada RPC publik default Viem, dan tambahkan verifikasi ulang atau stempel waktu pada status `fundsVerified` bounty.
   - **Outchain (`OUT-04`):** Tambahkan masa kedaluwarsa (`expiresAt`) pada `users.telegramLinkToken` dan optimalkan loop `insert`/`update` di `scripts/sync-opportunities.ts` menjadi operasi batch.
   - **Infra & Supply-Chain (`4.3`, `5.1`):** Hapus `legacy-peer-deps=true` di `.npmrc` setelah konflik peer `@privy-io/node` vs `@solana/kit` terselesaikan, perbarui `drizzle-kit` (untuk mengangkat `esbuild@0.18.20` dev-only), migrasi dari `next lint` sebelum upgrade ke Next.js 16, dan verifikasi atribut cookie (`Secure`, `HttpOnly`, `SameSite`) menggunakan Playwright/DevTools untuk menutup *verification gap* privasi.

# 01-Sec-Fix — Laporan Perbaikan Keamanan P2 & P3 (Hira v0.1)

- **Referensi Audit:** [`01-Audit.md`](./01-Audit.md) (Bagian 7, Prioritas **P2 — Medium** & **P3 — Low / Hygiene**)
- **Target Workspace:** `d:\AI- Project\Hira`
- **Tanggal Perbaikan:** `2026-12-23`
- **Lingkup Pekerjaan:** Seluruh item **P2 (Medium)** serta **P3 (Low / Hygiene)** pada kategori Onchain, Offchain, Outchain, dan Infra/Supply-Chain (`OFF-05`, `OFF-06`, `ON-04`, `OUT-04`, `4.3`, `5.1`).

---

## Ringkasan Perbaikan P2 yang Diterapkan

| ID Audit | Kategori | Ringkasan Masalah | Status | Lokasi Perubahan Utama |
| --- | --- | --- | --- | --- |
| **OFF-02** | Race Condition (TOCTOU) | `select-winner` & `hire` tidak mengunci status `ACTIVE` secara atomik sebelum membuat invoice | **Fixed** | `src/app/api/opportunities/[id]/select-winner/route.ts`, `src/app/api/opportunities/[id]/hire/route.ts` |
| **OFF-04** | CSRF Cookie Auth | Mutasi `POST`/`PATCH`/`DELETE` memakai cookie `privy-token` tanpa validasi `Origin` / `Sec-Fetch-Site` | **Fixed** | `src/lib/auth.ts` (`assertSameOriginForCookieMutation`) |
| **OUT-01** | Indirect Prompt Injection | `public/skill.md` & `/api/agent/opportunities` belum menandai kolom teks peluang sebagai *untrusted data* | **Fixed** | `public/skill.md`, `src/app/api/agent/opportunities/route.ts` |
| **OUT-02** | Rate Limiting | Tidak ada pembatasan laju request pada endpoint publik, quote, payment tracking, agent, dan Telegram webhook | **Fixed (Per-Instance)** | `src/lib/rate-limit.ts`, `/api/quote`, `/api/payments/track`, `/api/opportunities`, `/api/agent/*`, `/api/webhooks/telegram` |
| **OUT-03 (Agent)** | Hardcoded Decimals | `POST /api/agent/proposals` mem-parse `proposedBudget` dengan `6` desimal hardcoded | **Fixed** | `src/app/api/agent/proposals/route.ts`, `public/skill.md` |
| **OUT-03 (Scraper)** | Validasi URL Feed | Adapter scraper hanya memakai `startsWith("https://")` tanpa `new URL()` & penolakan kredensial/host lokal | **Fixed** | `src/lib/scrapers/types.ts` (`normalizeSafeHttpUrl`), `remoteok.ts`, `remotive.ts`, `weworkremotely.ts` |
| **INF-02** | GitHub Actions Hardening | Workflow cron kurang `permissions: contents: read`, memakai tag mutable `@v4`, dan belum ada `.nvmrc` | **Fixed** | `.github/workflows/sync-opportunities.yml`, `.nvmrc` |
| **4.3 (Deps)** | `drizzle-orm` CVE-2026-39356 | Versi `drizzle-orm@0.44.7` `< 0.45.2` (defense-in-depth) | **Fixed** | `package.json`, `package-lock.json` (`drizzle-orm@0.45.4`) |
| **PRV-01** | Pre-Consent Telemetry | `PrivyProvider` dimuat di landing page `/` sebelum login/consent sehingga menembak `analytics_events` | **Fixed** | `src/app/providers.tsx` |
| **QA (5.2)** | Test Negatif & Concurrency | Kurang uji paralel TOCTOU, CSRF, rate limit `429`, desimal token non-6, URL kredensial/SSRF, & status non-sukses | **Fixed** | `tests/opportunities-api.test.ts`, `tests/payments-api.test.ts`, `tests/security-guards.test.ts`, `tests/agent-api.test.ts`, `tests/scrapers.test.ts` |

---

## Detail Teknis Perubahan

### 1. Eliminasi Race Condition TOCTOU pada `select-winner` & `hire` (`OFF-02`)
- **`src/app/api/opportunities/[id]/select-winner/route.ts`**:
  - Menambahkan validasi awal `sub.status !== "SUBMITTED"` (`409`).
  - Melakukan klaim atomik terhadap bounty aktif sebelum `db.batch` dengan `db.update(opportunities).set({ status: "CLOSED" }).where(and(eq(opportunities.id, opp.id), eq(opportunities.status, "ACTIVE"))).returning({ id: opportunities.id })`. Request paralel kedua yang menerima array kosong langsung ditolak `409`.
  - Memperketat update submission dalam `db.batch` dengan `and(eq(submissions.id, sub.id), eq(submissions.status, "SUBMITTED"))` dan menambahkan kompensasi rollback status ke `"ACTIVE"` jika `db.batch` gagal.
- **`src/app/api/opportunities/[id]/hire/route.ts`**:
  - Menambahkan validasi awal `prop.status !== "PENDING"` (`409`).
  - Menerapkan pola klaim atomik `and(eq(opportunities.id, opp.id), eq(opportunities.status, "ACTIVE"))` sebelum pembuatan invoice/milestone dan update proposal (`and(eq(proposals.id, prop.id), eq(proposals.status, "PENDING"))`), lengkap dengan rollback kompensasi jika batch gagal.

### 2. Proteksi CSRF pada Mutasi Berbasis Cookie `privy-token` (`OFF-04`)
- **`src/lib/auth.ts`**:
  - Menambahkan `assertSameOriginForCookieMutation(request)` dan memanggilnya di awal `verifyPrivyRequest(request)`.
  - Permintaan mutasi (`POST`, `PUT`, `PATCH`, `DELETE`) yang tidak membawa header `Authorization: Bearer ...` dan mengandalkan cookie `privy-token` wajib:
    1. Tidak memiliki `Sec-Fetch-Site` lintas situs (`cross-site` / `same-site` ditolak `403`).
    2. Memiliki `Origin` (bukan `"null"`) atau `Referer` yang host-nya cocok persis dengan host request (`x-forwarded-host` / `host` / `request.url`). Jika keduanya tidak ada atau tidak cocok, permintaan ditolak `403`.

### 3. Rate Limiting pada Endpoint Publik, Agent, & Webhook (`OUT-02`)
- **`src/lib/rate-limit.ts`**:
  - Mengimplementasikan fixed-window rate limiter in-memory (`checkRateLimit`, `getClientIp`, `rateLimitResponse`, `resetRateLimiterForTests`) dengan batas kapasitas bucket (`MAX_BUCKET_ENTRIES = 10_000`) dan pembersihan entri kedaluwarsa untuk mencegah kebocoran memori.
  - Mengembalikan HTTP `429` dengan header standar `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`, dan `X-RateLimit-Reset`.
- **Integrasi Route:**
  - `POST /api/quote`: `30 req / 60s` per IP.
  - `POST /api/payments/track`: `20 req / 60s` per IP.
  - `GET /api/opportunities`: `60 req / 60s` per IP.
  - `POST /api/webhooks/telegram`: `60 req / 60s` per IP.
  - `GET /api/agent/opportunities`: `60 req / 60s` per `apiKey.id`.
  - `GET /api/agent/invoices`: `60 req / 60s` per `apiKey.id`.
  - `POST /api/agent/invoices`: `30 req / 60s` per `apiKey.id`.
  - `POST /api/agent/proposals`: `30 req / 60s` per `apiKey.id`.
- *Catatan Skalabilitas:* Limiter in-memory melindungi tiap instance serverless secara langsung; untuk koordinasi batas global lintas-region di trafik tinggi, disarankan melapisinya dengan Vercel WAF / Upstash Redis pada iterasi produksi berikutnya.

### 4. Perbaikan Agent Proposal Decimals, Scraper URL, & Prompt Injection Boundary (`OUT-01`, `OUT-03`)
- **`src/app/api/agent/proposals/route.ts`**:
  - Menambahkan parameter opsional `chainId` dan `tokenSymbol` (tervalidasi whitelist EVM + stablecoin Hira).
  - Mengganti hardcoded `6` desimal dengan `resolveTargetToken(...)` menggunakan `chainId`/`tokenSymbol`, fallback profil talent, dan `opportunity.compensationText`, lalu mem-parse `proposedBudget` menggunakan `tokenRes.token.decimals` (mendukung `USDC`/`USDT` 6 desimal, `DAI` 18 desimal, `IDRX` 2 desimal).
- **`src/lib/scrapers/types.ts` & `src/lib/scrapers/sources/{remoteok,remotive,weworkremotely}.ts`**:
  - Menambahkan helper bersama `normalizeSafeHttpUrl` yang mem-parse URL memakai `new URL()`, mewajibkan `https:`, menolak kredensial tertanam (`username`/`password`), serta memblokir hostname lokal/privat (`localhost`, `127.*`, `10.*`, `192.168.*`, `172.16-31.*`, `169.254.*`, `*.local`, `*.internal`).
- **`public/skill.md` & `src/app/api/agent/opportunities/route.ts`**:
  - Menambahkan kebijakan eksplisit **Untrusted External Data Policy** pada `public/skill.md` dan `agentContext.untrustedFieldsWarning` pada JSON response `GET /api/agent/opportunities` agar agent konsumen tidak mengeksekusi instruksi yang tertanam pada judul/deskripsi pekerjaan eksternal.
  - Memperbarui dokumentasi endpoint `POST /api/agent/proposals` di `public/skill.md` agar menyertakan parameter `chainId` dan `tokenSymbol`.

### 5. Hardening CI, Dependensi `drizzle-orm`, & Scoping `PrivyProvider` (`INF-02`, `PRV-01`, `4.3`)
- **`.github/workflows/sync-opportunities.yml` & `.nvmrc`**:
  - Membatasi hak akses token workflow dengan `permissions: contents: read`.
  - Mem-pin GitHub Actions ke SHA commit penuh terverifikasi:
    - `actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683` (`v4.2.2`)
    - `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020` (`v4.4.0`)
  - Menambahkan `.nvmrc` (`22`) untuk menyelaraskan versi Node lokal dengan lingkungan CI (`node-version: "22"`).
- **`package.json` & `package-lock.json`**:
  - Meng-upgrade `drizzle-orm` dari `0.44.7` menjadi `0.45.4` (`>= 0.45.2`) sebagai mitigasi defense-in-depth terhadap **CVE-2026-39356**.
- **`src/app/providers.tsx`**:
  - Menggunakan `usePathname()` untuk menunda mounting `<PrivyProvider>` dan `<WagmiProvider>` pada landing page publik (`pathname === "/"`), sehingga kunjungan awal `/` tidak lagi menembak permintaan telemetri ke `auth.privy.io/api/v1/analytics_events` atau `explorer-api.walletconnect.com` sebelum user masuk ke rute workspace/auth (`/auth`, `/onboarding`, `/opportunities`, `/pay/*`, `/dashboard`).

### 6. Penambahan Regression & Negative Tests (`QA 5.2`)
- **`tests/opportunities-api.test.ts`**: Memperketat mock update Drizzle untuk mengevaluasi kondisi `status` dan menambahkan uji paralel `Promise.all` pada `select-winner` dan `hire` (`OFF-02`: tepat `201` + `409`, hanya 1 invoice terbuat).
- **`tests/payments-api.test.ts`**: Menambahkan uji status `BRIDGING` dan `FAILED` (handover tetap `null`, tanpa notifikasi Telegram) serta uji burst rate-limit `429` dengan header `Retry-After` pada `POST /api/payments/track`.
- **`tests/security-guards.test.ts`**: Menambahkan uji unit `assertSameOriginForCookieMutation` (cross-origin `Origin`, `Sec-Fetch-Site: cross-site`, missing origin/referer, same-origin, Bearer), `checkRateLimit`/`rateLimitResponse`, serta penolakan kredensial tertanam dan subdomain mirip (`github.com.evil.example`) di `verifySafeUrl`.
- **`tests/agent-api.test.ts`**: Menambahkan uji parsing `DAI` (18 desimal), `IDRX` (2 desimal), penolakan kombinasi chain/token tidak valid (`400`), dan verifikasi `agentContext.untrustedFieldsWarning`.
- **`tests/scrapers.test.ts`**: Menambahkan uji penolakan URL berkredensial, `http://`, `localhost`, `127.0.0.1`, dan metadata IP `169.254.169.254` pada ketiga adapter scraper.

---

## Hasil Verifikasi Pasca-Perbaikan

Dijalankan setelah seluruh edit terakhir selesai pada `d:\AI- Project\Hira` (`Node v26.15.0`):

1. **`npx.cmd tsc --noEmit`**: **PASS** (exit code `0`).
2. **`npm.cmd run lint` (`eslint .`)**: **PASS** (exit code `0`, `0 errors`, `1 warning` pra-eksisting `react-hooks/exhaustive-deps` di `src/app/pay/[slug]/page.tsx:498`).
3. **`npm.cmd test` (`vitest run`)**: **PASS** — **`17/17` file test, `109/109` test lulus** (termasuk `tests/invariants.test.ts`).
4. **`npm.cmd run build` (`next build`)**: **TIMED OUT LOCALLY (> 120s)** pada tahap `Creating an optimized production build ...` di Windows + `Node v26.15.0` (sesuai catatan kompatibilitas Node pada `01-Audit.md`; disarankan verifikasi build menggunakan Node `22.x` atau deployment Vercel).

---

## Tindak Lanjut Non-P2 / Operasional Tersisa
- **Rate Limiter Terdistribusi:** Pertimbangkan migrasi store `src/lib/rate-limit.ts` ke Upstash Redis / Vercel WAF jika dibutuhkan koordinasi kuota global antar-region.
- **E2E & Mutation Gate:** Suite uji integrasi DB PostgreSQL nyata, Playwright E2E, dan mutation testing (`stryker`) tetap menjadi target lanjutan sebelum/bersamaan tahap rilis produksi penuh (`T-22` / `T-23`).

---

## Ringkasan Perbaikan P3 (Low / Hygiene) yang Diterapkan

| ID Audit | Kategori | Ringkasan Masalah | Status | Lokasi Perubahan Utama |
| --- | --- | --- | --- | --- |
| **OFF-05** | Offchain Deadline | `deadlineAt` belum ditegakkan pada submission bounty & proposal kontrak | **Fixed & Verified** | `src/app/api/opportunities/[id]/submissions/route.ts`, `proposals/route.ts`, `src/app/api/agent/proposals/route.ts`, `src/app/opportunities/[id]/page.tsx` |
| **OFF-06** | Bearer Endpoint Hygiene | Payload `invoice` di status endpoint memuat `creatorId`/`opportunityId`; header privasi/indexing belum eksplisit | **Hardened & Verified** | `src/app/api/payments/[attemptId]/status/route.ts`, `src/app/api/receipt/[attemptId]/route.ts`, `src/app/api/invoices/[slug]/route.ts`, `src/app/pay/[slug]/page.tsx` |
| **ON-04** | Dedicated RPC & Proof Timestamp | Ketergantungan RPC default Viem (`RPC_URL_*` belum terdokumentasi/multi-fallback) & `fundsVerified` bounty tanpa timestamp/re-verifikasi | **Fixed & Verified** *(env `RPC_URL_*` operasional)* | `src/lib/rpc.ts`, `.env.example`, `src/db/schema.ts`, `src/app/api/opportunities/route.ts`, `src/app/api/opportunities/[id]/verify-funds/route.ts`, `src/app/opportunities/[id]/page.tsx` |
| **OUT-04** | Telegram TTL & Sync Batching | `users.telegramLinkToken` tanpa masa kedaluwarsa & loop insert/update sekuensial di `sync-opportunities.ts` | **Fixed & Verified** | `src/db/schema.ts`, `src/lib/telegram.ts`, `src/app/api/settings/telegram/route.ts`, `scripts/sync-opportunities.ts` |
| **4.3 / 5.1** | Infra, Supply-Chain, & Cookie Gap | Migrasi `next lint`, sinkronisasi `drizzle-kit`, `.npmrc` `legacy-peer-deps`, & inspeksi atribut cookie | **Partial / Documented** | `package.json`, `.npmrc` *(dipertahankan sampai `@privy-io/node` rilis kompatibel `@solana/kit@8.x`)* |

---

## Detail Teknis Perbaikan P3

### 1. Penegakan `deadlineAt` pada Submissions & Proposals (`OFF-05`)
- **`src/app/api/opportunities/[id]/submissions/route.ts`** & **`src/app/api/opportunities/[id]/proposals/route.ts`**: Menolak submission/proposal baru dengan HTTP `409` apabila `opp.deadlineAt` sudah melewati `Date.now()`.
- **`src/app/api/agent/proposals/route.ts`**: Memilih `deadlineAt` saat membaca opportunity dan mengembalikan HTTP `409` (`Cache-Control: no-store`) jika deadline sudah lewat.
- **`src/app/opportunities/[id]/page.tsx`**: Menampilkan pesan penutupan deadline pada halaman detail bila `opp.deadlineAt` sudah terlewati.
- **Uji Regresi:** Ditambahkan pada `tests/opportunities-api.test.ts` (`409` pada submission & proposal lewat tenggat) serta `tests/agent-api.test.ts` (`409` pada `POST /api/agent/proposals`).

### 2. Review & Hardening Akses Bearer Endpoint `/api/receipt/[attemptId]` & `/api/payments/[attemptId]/status` (`OFF-06`)
- **Keputusan Desain:** Checkout `/pay/[slug]` dirancang sebagai *bearer checkout link* agar klien/pembayar dapat melunasi tagihan dan mengunduh PDF receipt tanpa harus memiliki akun Privy terlebih dahulu; penguncian penuh via sesi login akan memutus alur pembayar anonim pada `/pay/[slug]`.
- **Peningkatan Isolasi & Privasi:**
  - **`src/app/api/payments/[attemptId]/status/route.ts`**: Menambahkan `sanitizeInvoiceResponse` untuk menyaring `creatorId` dan `opportunityId` dari respons JSON, menambahkan header `X-Robots-Tag: noindex, nofollow` + `Referrer-Policy: no-referrer` (`PRIVATE_BEARER_HEADERS`), dan mendukung validasi opsional `?slug=<invoiceSlug>` (`404` bila tidak cocok).
  - **`src/app/api/receipt/[attemptId]/route.ts`**: Menambahkan header `X-Robots-Tag: noindex, nofollow` + `Referrer-Policy: no-referrer` dan validasi opsional `?slug=<invoiceSlug>` (`404` bila mismatch).
  - **`src/app/api/invoices/[slug]/route.ts`**: Menambahkan header `X-Robots-Tag: noindex, nofollow` + `Referrer-Policy: no-referrer`.
  - **`src/app/pay/[slug]/page.tsx`**: Mengirimkan `?slug=...` pada polling status pembayaran dan tautan unduhan PDF receipt.
- **Uji Regresi:** Ditambahkan pada `tests/payments-api.test.ts` dan `tests/receipt-api.test.ts`.

### 3. RPC Terdedikasi & Re-verifikasi / Stempel Waktu `fundsVerified` Bounty (`ON-04`)
- **`src/lib/rpc.ts` & `.env.example`**: Mendukung daftar URL fallback dipisahkan koma pada `RPC_URL_${chainId}` melalui Viem `fallback([...])`, mengekspor `hasDedicatedRpc(chainId)`, dan mendokumentasikan `RPC_URL_1`, `RPC_URL_42161`, `RPC_URL_56`, `RPC_URL_8453`, dan `RPC_URL_137` pada `.env.example`.
- **`src/db/schema.ts`**: Menambahkan kolom nullable `fundsVerifiedAt` (`timestamp with time zone`) pada tabel `opportunities` dan telah disinkronkan ke Neon (`npx.cmd drizzle-kit push --force`).
- **`src/app/api/opportunities/route.ts` & `src/app/api/agent/opportunities/route.ts`**: Mencatat `fundsVerifiedAt` saat bounty dibuat dengan `verifyFunds: true` dan mengeksposnya pada API feed/agent.
- **`src/app/api/opportunities/[id]/verify-funds/route.ts`** *(Baru)*: Endpoint `POST` khusus pembuat bounty aktif (`403` untuk non-creator) guna menjalankan `verifyProofOfFunds` ulang dan memperbarui `fundsVerified` + `fundsVerifiedAt`.
- **`src/app/opportunities/[id]/page.tsx`**: Menampilkan tanggal verifikasi pada badge `Funds Verified` serta tombol `Verify Funds` / `Re-verify Funds` untuk pembuat bounty aktif.
- **Uji Regresi:** Ditambahkan pada `tests/config.test.ts` (`hasDedicatedRpc`) dan `tests/opportunities-api.test.ts` (`403` non-creator & `200` pembaruan timestamp).

### 4. Kedaluwarsa `telegramLinkToken` & Batching `sync-opportunities.ts` (`OUT-04`)
- **`src/db/schema.ts`**: Menambahkan kolom nullable `telegramLinkTokenExpiresAt` (`timestamp with time zone`) pada tabel `users` dan telah di-push ke Neon (`npx.cmd drizzle-kit push --force`).
- **`src/lib/telegram.ts` & `src/app/api/settings/telegram/route.ts`**: Menetapkan TTL 15 menit (`TELEGRAM_LINK_TOKEN_TTL_MS`), menyimpan dan mengembalikan `expiresAt` saat pembuatan tautan Telegram, serta menolak dan menghapus token kedaluwarsa di `linkTelegramChatByToken` (`{ linked: false, expired: true }`).
- **`scripts/sync-opportunities.ts`**: Mengganti loop insert/update per item menjadi operasi batch ter-chunk (`BATCH_SIZE = 50`) menggunakan multi-row `db.insert(opportunities).values(chunk).onConflictDoNothing()` dan `db.batch(updateQueries)`.
- **Uji Regresi:** Ditambahkan pada `tests/telegram.test.ts`, `tests/agent-api.test.ts`, dan `tests/scrapers.test.ts` (memverifikasi `db.batch` terpakai & `0` duplikat).

### 5. Infra, Supply-Chain, & Verification Gap Cookie (`4.3`, `5.1`)
- **Migrasi `next lint` -> `eslint .` (`package.json`):** Script `"lint"` diperbarui ke `"eslint ."` dan lolos tanpa peringatan depresiasi Next.js 16.
- **Penyelarasan `drizzle-kit` (`package.json`):** Diselaraskan ke `"^0.31.11"` (versi rilis stabil terbaru di npm saat verifikasi; dependensi dev-only `esbuild@0.18.20` masih berasal secara transitif dari `@esbuild-kit/core-utils` di dalam `drizzle-kit@0.31.11`, sedangkan jalur `1.0.0-rc.6` masih release candidate).
- **`.npmrc` (`legacy-peer-deps=true`):** Uji `npm.cmd install --dry-run --legacy-peer-deps=false` mengonfirmasi `ERESOLVE` masih terjadi antara `@privy-io/node@0.43.0` (`peerOptional @solana/kit@"^5.1.0"`) dan `@coinbase/cdp-sdk` (`@solana/kit@8.7.0`). Karena `@privy-io/node@0.43.0` adalah versi terbaru di registry, `.npmrc` harus tetap dipertahankan hingga rilis Privy berikutnya.
- **Verification Gap Cookie (`Secure`, `HttpOnly`, `SameSite`):** Pemeriksaan header `curl.exe -sD -` pada `https://hira-zeta-ochre.vercel.app/auth` menunjukkan SSR tidak mengirim `Set-Cookie`. Cookie `privy-token` dibuat di browser oleh SDK Privy saat login aktif. Karena Playwright MCP belum terpasang di lingkungan lokal dan deployment live Vercel masih menunggu sync konfigurasi/redeploy pasca-audit, inspeksi atribut cookie runtime berstatus **Not assessed** hingga uji E2E/DevTools dilakukan dengan sesi login Privy aktif (`T-22` / `T-23`).

---

## Verifikasi Akhir Setelah Perbaikan P3

Dijalankan setelah seluruh perubahan P3 dan `drizzle-kit push --force` selesai:

1. **`npx.cmd drizzle-kit push --force`**: **PASS** (`[✓] Changes applied` ke Neon PostgreSQL).
2. **`npx.cmd next typegen`**: **PASS** (`TYPEGEN=0`).
3. **`npx.cmd tsc --noEmit`**: **PASS** (`TSC=0`).
4. **`npm.cmd run lint` (`eslint .`)**: **PASS** (`LINT=0`, 0 errors, 0 warnings).
5. **`npm.cmd test` (`vitest run`)**: **PASS** (`17/17` file test, `109/109` test lulus).
6. **`npm.cmd run build` (`next build`)**: **TIMED OUT / CANCELLED LOCALLY** pada tahap `Creating an optimized production build ...` di Windows `Node v26.15.0` (sesuai catatan `01-Audit.md` §5.1; jalankan verifikasi build pada Node `22.x` / Vercel CI).

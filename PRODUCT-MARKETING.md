# Product Marketing Context — Hira

**Document version:** v1
**Last updated:** 2026-12-23

## Product Overview
**Brand name:** Hira (*Hi-ra*)
**One-liner:** Global Web3 talent and freelance hub with built-in non-custodial stablecoin invoicing and payment-gated file handover.
**What it does:** Hira curates global Web3 freelance gigs, bounties, and remote contracts (Tech and Non-Tech) in one workspace. Once a freelancer wins a project, Hira lets them send a payment link or milestone invoice where the client pays in any supported EVM stablecoin and the freelancer automatically receives their preferred stablecoin (USDT, USDC, DAI, or IDRX) in their wallet, with deliverables auto-unlocked upon on-chain settlement.
**Product category:** Global Web3 Talent & Freelance Hub (with embedded cross-border stablecoin invoicing).
**Product type:** Two-sided talent discovery hub + non-custodial B2B/freelance invoicing tool (English-first, global with strong Indonesia/SEA corridor support).
**Business model:** Free opportunity board (acquisition engine) + `0.3%` flat on-chain integrator fee on settled invoices/transfers. Planned Phase 1.5: B2B workflow SaaS ($29–$99/mo for batch payroll, multi-sig, tax/accounting export). Planned Phase 2: IDR off-ramp revenue share with regulated stablecoin issuers.

## Target Audience
**Target companies (Senders):** Global Web3 startups, DAOs, crypto agencies, and remote-first teams paying international freelancers, remote workers, and vendors from stablecoin treasuries.
**Target talent (Primary Acquisition Wedge):** Web3 freelancers, remote builders, and agencies (Tech: developers, smart contract engineers, designers; Non-Tech: community managers, marketers, BD, content, operations), especially in Indonesia and Southeast Asia.
**Decision-makers:** Freelancers/solo contractors (choose the invoicing link) and Operations/Finance leads at global Web3 teams (approve and pay the invoice).
**Primary use case:** Finding vetted global Web3 freelance opportunities and getting paid cross-chain without manual bridging, wrong-network losses, or unpaid deliverable risk.
**Jobs to be done:**
- Find legitimate global Web3 gigs (Tech and Non-Tech) without trawling 10 scattered boards.
- Get paid cleanly in my preferred stablecoin and chain regardless of what chain my client uses.
- Deliver digital work (video, design, code links) safely so files only unlock once payment settles on-chain.

## Personas
| Persona | Cares about | Challenge | Value we promise |
|---|---|---|---|
| **Web3 Freelancer (Primary Wedge)** | Consistent global gigs, fast net payout, not getting ghosted after delivery | Scattered job boards, manual bridge/swap fees, wrong-chain anxiety, unpaid handovers | Curated daily Web3 gigs + 30-second invoice link + auto-swap to preferred stablecoin + payment-gated handover |
| **Web3 Ops / Finance Lead (Payer)** | Paying contractors from existing treasury chain, clean audit trail for accounting | Contractors request 5 different chains/tokens; manual bridging wastes hours; no structured receipts | Pay once from existing EVM wallet (Ethereum, Arbitrum, BSC, Base, Polygon) + instant PDF receipt + transparent 0.3% fee |

## Problems & Pain Points
**Core problem:** Cross-border Web3 freelancers face two connected bottlenecks: fragmented discovery for global gigs, and high-friction payouts where client treasury chains/stablecoins mismatch contractor wallets while digital handover relies on blind trust.
**Why alternatives fall short:**
- Traditional remittance (SWIFT, Payoneer, Wise) charges 2%–5% FX spread/fees, takes 2–5 days, and does not connect to Web3 stablecoin treasuries.
- Raw DEX/bridge tools (LI.FI, Jumper, Squid) have zero invoicing, zero sequential milestones, zero file handover gating, and zero accounting receipts.
- Enterprise crypto payroll tools (Request Finance, Rise) are heavy, B2B-sales-oriented, lack a talent/opportunity hub, and ignore IDR stablecoin corridors (IDRX).
**What it costs them:** Lost hours bridging manually, 2%–5% lost to traditional FX/fees, permanent fund loss from wrong-network transfers, and unpaid work after early file delivery.
**Emotional tension:** Fear of losing money to a wrong chain click; anxiety of sending final work before payment clears; fatigue from hunting scattered Web3 gigs.

## Competitive Landscape
**Direct:** Request Finance, Rise Works, Copperx — fall short because they lead with heavy enterprise payroll UX, lack an organic Web3 talent hub, and do not prioritize Indonesia/SEA stablecoin corridors (IDRX).
**Secondary:** Web3.career, Superteam Earn, CryptocurrencyJobs — fall short because they stop at job listings and offer zero built-in cross-chain invoicing, milestone tracking, or file handover.
**Indirect:** Wise, Payoneer, manual Metamask/CEX transfers — fall short due to 2%–5% fees, slow settlement, or manual cross-chain friction with no receipts.

## Differentiation
**Key differentiators:**
- **Talent-Hub-First Trojan Horse:** Free curated Web3 opportunities (Tech + Non-Tech) drive daily organic habits; invoicing is embedded right where freelancers already work.
- **Any-to-Any EVM Stablecoin Routing:** Client pays in their chain/token; freelancer receives theirs automatically across Ethereum, Arbitrum, BSC, Base, and Polygon (including IDRX).
- **Link-Gated Handover:** Encrypted cloud links/passwords automatically unlock only after on-chain settlement is verified `COMPLETED`.
- **100% Non-Custodial:** Zero custody risk, exact ERC-20 approval only, verifiable on-chain proofs.
**Why customers choose Hira:** One calm workspace from finding the gig to getting paid and handing over files, at 0.3% transparent fee instead of 3%–5% traditional rails.

## Objections
| Objection | Response |
|---|---|
| "Is my money safe with a new platform?" | Hira is 100% non-custodial. We never hold your private keys or touch your funds; payments flow directly from sender wallet through audited routing contracts to recipient wallet, with exact-amount ERC-20 approval only. |
| "What if a client disputes the work and wants a refund?" | Hira is a direct settlement tool, not an escrow or arbitrator. On-chain payments are final, so use sequential Milestones (e.g., 50% upfront, 50% final) and Link-Gated Handover to align trust before each transfer. |
| "Why pay 0.3% if I can send USDC directly?" | If both sides use the same chain and token and need no invoice, milestones, handover lock, or PDF receipt, send directly. Hira saves hours and eliminates wrong-chain mistakes when chains/tokens differ or when finance needs clean receipts. |

**Anti-persona:** Traditional non-crypto corporations without stablecoin treasuries (Phase 2), users demanding custodial escrow/dispute arbitration, and speculative/volatile token traders.

## Switching Dynamics (JTBD Four Forces)
- **Push:** Wasting time manually bridging/swapping client payments, losing 3%–5% on Payoneer/SWIFT, and chasing clients after sending files.
- **Pull:** Free curated Web3 gigs + 1-click invoice links where clients pay in any EVM stablecoin + automatic file unlock on settlement.
- **Habit:** Sending raw wallet addresses over Telegram/Discord and manually checking block explorers.
- **Anxiety:** Fear of connecting wallets to a new app or funds getting stuck mid-bridge (mitigated by 100% non-custodial flow, audited routers, sanctions check, exact approval, and live tx hash tracking).

## Customer Language
**How they describe the problem:**
- "Client only pays USDT on Ethereum/BSC, but I want USDC on Base or IDRX."
- "Tired of losing 4% to Payoneer and waiting 3 days."
- "Sent the final video/files and now the client is ghosting my invoice."
**How they describe Hira:**
- "Find Web3 gigs and send one invoice link that handles the swap for you."
**Words to use:** Settle, paid in full, non-custodial, exact approval, transparent fee, verified on-chain, handover unlock, Web3 talent hub.
**Words to avoid:** Revolutionary, seamless, frictionless, Web3-powered, bank-grade, guaranteed, escrow, wagmi, gm, degen.

## Brand Values
**1. We never touch your money.**
Your funds move directly from sender wallet to recipient wallet through audited routing contracts—never through a Hira wallet.
*Costs us:* We cannot offer paid escrow/arbitration or earn yield on user float.

**2. No surprise deductions.**
Senders see gas, bridge fee, Hira's 0.3% fee, and guaranteed minimum output upfront before signing.
*Costs us:* We cannot hide markup inside exchange spreads, and we block swaps with >2% price impact even when it costs us a fee.

**3. Paid first, delivered automatically.**
Encrypted deliverable links stay locked until on-chain settlement completes, then unlock instantly for the payer.
*Costs us:* We refuse to host heavy video/file storage on our servers (link-gated only), giving up storage upsells to keep burn near zero.

**4. Built for builders, not crypto jargon.**
Clean fintech clarity for both Tech and Non-Tech talent and global finance teams—no trading noise or slang.
*Costs us:* We reject volatile tokens and DeFi speculation features that could inflate short-term volume.

**Where each one is enforced:**
1. `constitution.md` §1 (100% Non-Custodial, No Custom Contracts, Exact ERC-20 Approval Only).
2. `constitution.md` §3 (Upfront Fee Breakdown, Sender-Pays-Fees, Liquidity & Price Impact Gate `> 2%`).
3. `spec.md` FR-16 & `plan.md` §2 (AES-256-GCM Link-Gated Handover, zero file hosting).
4. `constitution.md` §2 (Whitelisted Stablecoins Only: USDT, USDC, DAI, IDRX).

## Brand Voice
| Attribute | Means | Doesn't mean | Example line |
|---|---|---|---|
| **Direct** | Short sentences, exact numbers, zero filler | Cold or robotic | "0.3% flat fee. Settled in ~45 seconds." |
| **Calmly Transparent** | State on-chain finality and limits plainly | Fear-mongering or hyping "100% safe" | "On-chain transfers are final. Hira never holds your funds." |
| **Fintech-Clean** | Clear work/business language for global teams | Crypto slang or hype | "They pay USDT on Arbitrum. You receive USDC on Base." |

**Tone by context:**
- **Talent Hub / Discovery:** Energetic, curated, practical ("12 new Web3 marketing & dev gigs added today").
- **Invoice Checkout (`/pay/[slug]`):** Calm, institutional, zero clutter ("Invoiced via Hira — Web3 Freelance Workspace").
- **Errors / Blocked Quotes:** Factual, protective, actionable ("Price impact exceeds 2% on this pair. Try USDC on Base or reduce amount.").
- **Notifications (Telegram):** Ultra-brief status + verifiable tx hash link.
**Terms we own:** Hira Workspace, Link-Gated Handover, Any-Stablecoin Invoice.
**Never use (and why):** *Escrow* (legally inaccurate—Hira is non-custodial), *guaranteed/risk-free* (misleading for on-chain bridges), *seamless/revolutionary* (empty AI slop), *wagmi/gm* (alienates finance teams and non-tech clients).

## Psychological Strategy (Applied Mental Models)
- **Zero-Price Effect + Reciprocity:** Free curated Web3 job board builds daily habit and goodwill before ever asking for a 0.3% invoice fee.
- **Foot-in-the-Door:** Browse gigs -> sign in with email/wallet -> create 1st invoice link -> collect payment.
- **Loss & Regret Aversion:** Emphasize eliminating wrong-chain losses and unpaid work via auto-routing and Link-Gated Handover.
- **Anchoring:** Frame `0.3%` fee explicitly against 3%–5% traditional wire/Payoneer fees and multi-day delays.
- **Pratfall Effect:** Openly stating what Hira does *not* do (no custody, no escrow) builds higher trust in a skeptical Web3 market.

## Proof Points
**Metrics:** Pre-launch (v0.1 MVP). Target initial proof: 3 real cross-chain settlements on L2 mainnet ($1–$5 smoke test + first 3 live contractor invoices).
**Customers / Testimonials:** Pending first pilot cohort.

## Goals
**Business goal:** Acquire Web3 freelancers (Tech & Non-Tech) organically via the opportunity hub and convert active freelancers into repeat stablecoin invoice creators.
**Conversion action:** Primary: `Create & share first Invoice Link`. Secondary: `Completed cross-chain settlement (0.3% fee)`.

## Learnings
*Decisions and tested lessons. Newest first.*
| Date | Learning | Evidence | Applies to | Status |
|---|---|---|---|---|
| 2026-12-23 | Lead public branding with Web3 Talent Hub ("Trojan Horse") rather than payment infrastructure to lower cold-user trust barriers, while keeping `/pay/[slug]` fintech-clean for corporate payers. | Founder strategic decision (pre-launch) | Positioning, landing page, checkout UX | active |

## Changelog
- v1 (2026-12-23) — Initial product marketing context for **Hira** (Talent-Hub-First positioning, non-custodial stablecoin invoicing, Link-Gated Handover, and applied marketing psychology).

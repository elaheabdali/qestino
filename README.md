# Qestino (قسطینو)

**Buy now, pay in installments.** Qestino is a BNPL (buy-now-pay-later) credit platform for the Iranian market: customers get shopping credit and a transparent installment schedule, merchants sell on credit and receive settlements, and admins review credit applications and reconcile the money.

> **One-line pitch:** a complete installment-credit platform — OTP onboarding with a real Iranian national-code checksum, a derived-balance ledger that reconciles itself, lazy overdue/penalty derivation, pro-rated merchant subscriptions, SSE notifications, AI document extraction, and a Prisma/Postgres adapter behind the same store interface the in-memory test store implements.

## Live demo

**Live demo: [qestino.vercel.app](https://qestino.vercel.app)** — deployed 2026-11-29 on Vercel + Neon Postgres; sign in with a demo account below (the OTP code is shown on screen in demo mode).

## Demo accounts

Seeded demo users (the same seed runs in the in-memory store and in Postgres):

| Role | Phone | Panel |
|---|---|---|
| Customer | `09120000001` | `/fa/dashboard` |
| Merchant | `09120000002` | `/fa/merchant` |
| Admin | `09120000003` | `/fa/admin` |

**How login works in the demo:** there is no password. Enter the phone on `/fa/login`, and because `DEMO_OTP=true` the 5-digit one-time code is shown on the login page itself in a labelled “Demo code” box (in production the same flow sends the code by SMS and the box disappears — see *Auth* below). Every other rule is real: codes are HMAC-hashed at rest, expire in 2 minutes, and are rate-limited.

## Features by role

**Customer**
- OTP login; 4-step credit application wizard (per-step Zod validation, draft auto-save/resume, document upload with national-card square crop, optional AI extraction of the card with checksum-validated, user-confirmed prefill)
- Wallet with gateway top-up (Zarinpal sandbox or the in-app mock gateway), full transaction history
- BNPL shop and checkout: live installment schedule from the real engine before committing, down payment by wallet or gateway, failed-payment recovery that consumes no credit
- Installments panel: derived overdue state and live late penalties (never stored), pay per installment or early-payoff a whole order, credit released automatically as installments settle

**Merchant**
- Storefront orders with the commission rate **snapshotted at purchase time** from the active subscription plan
- Settlements: share booked pending at sale, recognised when an admin settles; payouts requested against the derived settled balance and decided exactly once
- Subscriptions: three plans, lazy expiry and auto-renewal (no cron), mid-period plan changes with integer-Toman pro-rating that never moves the period end
- Real-time notifications (SSE) for orders, settlements, payouts, refunds and subscription events

**Admin**
- Credit review queue with a suggested limit of `min(requested, 6 × monthly income)`; rejection requires a reason
- Settlement batches, payout decisions, order refunds (paid penalties explicitly not refunded; pending shares voided, settled shares clawed back)
- A generic DataTable (sorting, pagination, selection, bulk actions) with real CSV exports
- A reconciliation page that replays the posting rules over the ledger and flags any disagreement

## Architecture highlights

- **The ledger is the only source of truth for money.** Balances are *derived* (`Σ settled credits − Σ settled debits`), never stored; postings are append-only with deterministic idempotency keys, enforced in Postgres by a unique constraint.
- **Lateness is a derivation, not a state.** Overdue status, accrued penalties, subscription expiry and credit usage are all computed lazily at read time from stored facts — no sweeps, no cron, nothing that can drift.
- **One async `DataStore`, two adapters.** The in-memory store (tests, offline demo) and the Prisma + Postgres (Neon) adapter implement the same contract; the app selects Postgres when `DATABASE_URL` is set and never loads Prisma otherwise. Money crosses the adapter boundary as `BigInt`.
- **Payments behind one provider interface** — Zarinpal sandbox (with the Rial↔Toman conversion isolated inside the provider) and a mock gateway that returns through the *same* callback route, so failure/replay paths are exercised identically offline. A verified intent is applied at most once.
- **Pro-rating is a pure function** shared by the quote the merchant confirms and the posting path that charges it; a gateway plan change applies the quote captured on the intent, never a recomputation.

## Testing

| Suite | What | Result |
|---|---|---|
| Vitest + React Testing Library | Engine, ledger, orders, subscriptions, notifications, AI client, server services, components — **116 tests** | **116/116 passing** |
| Playwright (Chromium) | 8 end-to-end specs + 2 auth setup steps against the **production build** in memory mode: landing + calculator, theme/locale switch, UI OTP login, role guard, and one serial money journey (credit wizard → admin approval → mock-gateway wallet top-up → BNPL purchase with wallet down payment → first installment paid) | **10/10 passing** |

Run them with `npm run test` and `npm run test:e2e`. The E2E suite has already paid for itself: it caught a real intermittent page crash (an unclamped animation frame in the money `CountUp` could render a negative amount and trip the money formatter's assertion) — fixed in the component, with a unit regression test; see Phase 7b below.

## Performance (measured, local production build)

First Load JS, measured as the sum of the JS chunks referenced by each route's initial HTML in the production build (shared + route-specific chunks):

| Route | JS chunks | Raw | Gzip |
|---|---|---|---|
| `/fa` (landing) | 12 | 779 kB | 244 kB |
| `/fa/shop` | 12 | 773 kB | 242 kB |
| `/fa/dashboard` | 13 | 778 kB | 244 kB |

Lighthouse (performance category, mobile emulation) against the same local production build: **score 69**, LCP 3.1 s, CLS 0, TBT 1,340 ms, FCP 0.9 s. Environment caveats, stated plainly: the audit ran on a small shared-CPU sandbox VM with the app server and Chrome competing for the same cores, and the sandbox cannot reach Google Fonts, so text rendered in fallback system fonts. Treat these as a local baseline only.

**Live, measured on the production deployment** ([qestino.vercel.app](https://qestino.vercel.app), PageSpeed Insights, desktop, 2026-11-29): **Performance 99 · Accessibility 96 · Best Practices 100 · SEO 100**.

## Phase 1 scope

- Project scaffold: Next.js (App Router), strict TypeScript, Tailwind CSS, ESLint, Vitest + React Testing Library
- Design system with CSS-variable tokens, light + dark themes
- Full bilingual UI: Persian (default, RTL) and English (LTR) via next-intl
- Landing page with an interactive installment calculator powered by the real engine
- OTP authentication (demo mode) with role-based access control: customer / merchant / admin panels
- The money + installment engine: pure functions, integer Toman only, heavily unit-tested

## Stack

| Layer | Choice | Why |
|---|---|---|
| Framework | Next.js (App Router, Server Components) | SSR/SEO for public pages, server-side role guards for panels |
| Language | TypeScript (strict) | Money logic must be type-safe |
| Styling | Tailwind CSS v4 + CSS variables | Theme tokens switch light/dark without component changes |
| i18n | next-intl | Locale routing, RTL/LTR, Jalali dates for `fa` |
| Theme | next-themes | Persisted, system-aware, no flash of wrong theme |
| Motion | Motion (`motion` package) | Entrance/step animations, respects `prefers-reduced-motion` |
| Icons | Lucide (`lucide-react`) only | One consistent icon set, no emoji in UI |
| Client UI state | Zustand | Ephemeral state only (e.g. calculator inputs) |
| Server state | TanStack Query | Cache/invalidation for API data (wired in providers) |
| Forms | React Hook Form + Zod | One schema validates phone and OTP code on the client |
| Tests | Vitest + React Testing Library | Engine unit tests + calculator component tests |

## Design system

Palette (approved): primary navy `#0B1F3A`, teal `#0E7C7B`, gold accent `#E3A008`.
Light background `#F6F8FB`; dark background is a deep navy (`#071426` family) — not grey.
All semantic tokens (`--background`, `--surface`, `--foreground`, `--teal`, `--accent`, …) live in `src/app/globals.css` and switch under the `.dark` class set by next-themes; components only reference semantic Tailwind names (`bg-surface`, `text-muted`, `bg-teal`, …).



**Fonts:** Inter (English) and Vazirmatn (Persian) are loaded via a Google Fonts `<link>` with `display=swap` and strong system-font fallbacks. This avoids any build-time font fetch (`next/font/google` fails in restricted build networks), and text is never blocked waiting on font files.

**Internationalisation:** locales `fa` (default) and `en` under `src/app/[locale]/`, messages in `messages/fa.json` / `messages/en.json`. `dir` is set automatically (`rtl` for fa, `ltr` for en), money and due dates are formatted per locale (Persian digits + Jalali dates in fa).

## Auth: OTP + RBAC (demo)

Demo accounts (seeded in the in-memory store):

| Role | Phone |
|---|---|
| Customer | `09120000001` |
| Merchant | `09120000002` |
| Admin | `09120000003` |

Flow: `POST /api/auth/request-otp` → a 5-digit code is generated, stored **hashed** (HMAC), with a 2-minute expiry and a rate limit of **3 requests per 10 minutes per phone** (max 5 verify attempts). `POST /api/auth/verify-otp` checks the code and sets an **httpOnly session cookie** containing an HMAC-signed payload (user id, phone, role, expiry) signed with `AUTH_SECRET`. `GET /api/auth/me` reads it; `POST /api/auth/logout` clears it.

**Demo mode:** when `DEMO_OTP=true`, the request-otp response also returns the code and the login page displays it in a clearly labelled “Demo code” box. This flag must **never** be enabled in a real production deployment — with a real SMS provider (e.g. Kavenegar) the code leaves via SMS and this branch disappears. The OTP provider is abstracted behind `src/server/auth.ts` for exactly that swap.

**Role guard:** each panel (`/[locale]/dashboard`, `/[locale]/merchant`, `/[locale]/admin`) is protected by a layout-level server guard (`src/server/guard.ts`): unauthenticated users are redirected to login, and a signed-in user opening another role’s panel is redirected to their own. The guard lives in layouts (Node runtime) rather than middleware because the HMAC session verification uses Node crypto.

**Persistence:** The app runs behind a clean async `DataStore` interface (`src/server/store.ts`) with two implementations: the original in-memory store (tests, offline demo) and a Prisma + Postgres (Neon) adapter selected automatically when `DATABASE_URL` is set — see Phase 7a below. Routes and UI never changed when the database arrived; only call sites gained `await`.

## Phase 2: Credit applications

**Flow.** A customer completes a 4-step wizard (`/[locale]/dashboard/credit`): personal details → employment → requested amount → documents + review. An admin reviews the queue (`/[locale]/admin/credit`, filter synced to the URL) and approves with a credit limit or rejects with a mandatory reason. The customer watches the outcome on a status timeline in their dashboard.

**Wizard.** React Hook Form + Zod with one schema per step; the national ID field validates the real Iranian national-code checksum (`validateNationalCode` in `src/lib/credit.ts`, unit-tested). The draft **auto-saves** (debounced) to `PUT /api/credit/draft` with a visible "Draft saved" indicator, so an application can be resumed on any device. Money inputs are formatted with the money formatter as the user types (Persian digits in `fa`).

**State machine.** `draft → submitted → under_review → approved | rejected` — encoded once in `src/lib/credit.ts` (`canTransition`) and enforced by every route. Submitting re-validates completeness **on the server** (all steps valid + national card and payslip uploaded); the wizard's own checks are only UX. Opening an application in the admin detail view moves it `submitted → under_review`; a decision made straight from the queue passes through `under_review` first, so no state is ever skipped.

**Suggested-limit rule.** The decision form defaults the limit to `min(requestedAmount, 6 × monthlyIncome)` — six months of income as a conservative, explainable affordability ceiling. The admin can override it; on approval the limit is written to the user record (`user.creditLimit`), which is what later phases spend against.

**Documents.** Drag-and-drop or click upload with per-file states (validating → uploading → done/error), progress tied to the real request, image previews, and a dependency-free canvas square-crop dialog for the national-card photo. Validation is shared client/server (`validateDocument`): JPEG/PNG/WebP/PDF only, ≤ 2 MB; the server also cross-checks the declared size against the actual payload and replaces (never duplicates) a re-uploaded document kind.

**Storage — honest note.** In this phase documents are stored as data URLs inside the in-memory store, so the whole flow is demoable without infrastructure. That is **not** the production design: in Phase 7 uploads move to Vercel Blob and the application row will keep only a storage key — the `CreditDocument` shape and the API contract already anticipate that swap.

## Phase 3: Ledger, wallet & BNPL checkout

**The ledger is the only source of truth for money** (`src/lib/ledger.ts`). Every movement is an append-only `LedgerEntry` on an account (`wallet:<userId>`, `credit:<userId>`, `merchant:<merchantId>`, `platform:fees`) with a direction, a status (`pending | settled | failed | refunded`) and a unique idempotency key. **No balance is ever stored**: a balance is *derived* — `Σ settled credits − Σ settled debits` — so the books can always be reconciled by replaying entries, and a derived balance cannot silently drift from them the way a stored, incrementally-updated number can. Pending entries (e.g. merchant settlements, paid out in Phase 5) are obligations, not money, and never count toward a balance.

**Idempotency is designed in two layers.** (1) A `PaymentIntent` is verified at most once: the callback handler returns the stored result for an already-verified intent and performs no side effects, so a replayed callback — user refresh, gateway retry — posts nothing twice. (2) Every ledger posting uses a deterministic key derived from the domain event (`topup:<intentId>`, `order:<orderId>:credit`, …) and the ledger itself refuses a duplicate key. Either layer alone would be enough; together they make double-posting structurally impossible rather than merely unlikely.

**Payment providers sit behind one interface** (`src/server/payments/`): `requestPayment → {authority, payUrl}`, `verifyPayment → {refId}`. `ZarinpalSandboxProvider` calls the real sandbox API (`sandbox.zarinpal.com/pg/v4/payment/request.json` / `verify.json`); note the unit boundary — the v4 API denominates in Rial, Qestino in Toman, so conversion (×10) happens inside that provider and nowhere else. `MockProvider` serves an in-app simulated gateway page (`/[locale]/pay/[authority]`) where the payer explicitly chooses success or failure, then returns through the *same* callback route (`GET /api/payments/callback?Authority=…&Status=OK|NOK`) a real gateway uses — so failure and recovery paths are exercised identically offline. Enable the real sandbox with:

```bash
PAYMENT_PROVIDER="zarinpal-sandbox"
ZARINPAL_MERCHANT_ID=""   # optional; the sandbox test merchant is used otherwise
```

**Order state machine.** `payment_pending → active` on a verified down payment (gateway) or an atomic wallet debit; `payment_pending → payment_failed` when the gateway *request* itself fails; `→ cancelled` only by explicit action. A payer cancelling at the gateway (callback `Status=NOK`) does **not** move the order — it stays `payment_pending` with a retry CTA.

**Recovery rules (all unit-tested).** Gateway request throws → order `payment_failed`, **zero** ledger entries, **zero** credit consumed; retry creates a *new* intent for the same order (never reuses a dead authority, so a late callback from the old attempt cannot collide). Credit is consumed exactly once, at activation: a settled `credit:<userId>` debit of the financed total, a *pending* merchant credit of `totalPrice − commission`, and a *pending* platform-fees credit of the commission. Available credit is `creditLimit − Σ financed totals of active orders`; pending/failed orders reserve nothing, and a purchase whose financed total exceeds the available credit is blocked in the UI and re-checked on the server.

**Catalog.** Three seeded merchants (electronics, home appliances, fashion; the merchant demo user owns the first) with ten products, browsable at `/[locale]/shop`; checkout at `/[locale]/shop/[productId]` requires an approved credit application and shows a live schedule from the Phase 1 engine before anything is submitted.

## Phase 4: Installments panel — derived overdue & penalty, credit release, early payoff

**Nothing about lateness is ever stored.** An unpaid installment whose due date has passed *is* overdue — but that is a derived state, computed lazily at read time from `(status, dueDate, today)` by `deriveInstallmentState` in `src/lib/orders.ts`, the same lazy pattern as subscription expiry: there is no nightly sweep flipping rows to `overdue`, and the stored installment status is only ever `unpaid | paid`. The late penalty is likewise **derived, never stored**: every read and every payment computes it fresh with the Phase 1 engine (`latePenalty`, 0.1%/day, capped at the installment amount) as of that moment. The only penalty ever persisted is the one actually paid, recorded on the installment (`penaltyPaid`) at settlement — so the books never contain a penalty nobody paid, and a penalty can never "grow" in two places at once.

**Credit release is a definition, not a step.** Phase 4 redefines the one and only credit-usage formula (`usedCredit` in `src/lib/orders.ts`):

```
usedCredit = Σ amounts of UNPAID installments across ACTIVE orders
```

Before any payment this equals the financed total of active orders (a schedule sums exactly to it), so Phase 3 semantics are unchanged. But now paying an installment releases exactly that installment's amount of credit *automatically* — there is no separate release operation to forget or double-run — and completing an order releases all of it. The Phase 3 activation entry on the `credit:<userId>` ledger account remains the historical record of credit granted; repayments post matching `credit` entries (`refType=installment`) as installments settle.

**Settling one installment** (`settleInstallment` in `src/server/payments/service.ts`) posts, atomically in effect: a wallet debit of `amount + penalty` (wallet path only — gateway money never touches the wallet), a settled repayment credit on `credit:<userId>`, and — when a penalty applies — a separate settled credit on `platform:fees` with `refType=penalty`, so penalty income is always distinguishable from installment principal. Double payment is impossible by construction: the wallet path rejects an already-paid installment with `409`, the gateway path returns an idempotent no-op (and a verified intent is never re-applied by the shared callback), and every posting carries a deterministic idempotency key the ledger itself refuses to duplicate. An insufficient wallet balance is checked *before* any posting, so a rejected payment writes nothing.

**Early payoff — a deliberately simple model.** The payoff total is `Σ unpaid installment amounts + penalties accrued on overdue installments only`. Future installments carry **no extra charge**, and there is **no fee rebate** for paying early: the service fee was earned when the purchase was financed, and un-earning it would require a pro-rating rule the business has not defined. The model is one line of arithmetic (`payoffTotal` in `src/lib/orders.ts`), is stated to the customer before they pay, and can be replaced by a rebate policy later without touching settlement code. Wallet payoff is a *single* aggregate wallet debit (`payoff:<orderId>:wallet`) plus the normal per-installment settlement entries; gateway payoff is a single `order_payoff` intent settled by the same callback. When the last installment of an order settles — singly or via payoff — the order becomes `completed`.

**Panel.** `/[locale]/dashboard/installments` shows summary cards (next due, total outstanding, overdue amount + accrued penalty, total paid), a unified list across all active/completed orders with URL-synced filter chips (`all | upcoming | overdue | paid`; the upcoming chip includes due-soon, ≤ 3 days), per-row pay actions, early-payoff quotes per active order, and a payment history built from the installment-repayment and penalty ledger entries. The order detail page shows the same per-installment state, paid date/amount/penalty/method, and a payoff banner while the order is active.

## Phase 5: Merchant + admin operations — settlements, payouts, refunds, reconciliation

**Settlements.** At activation (Phase 3) the merchant share and the platform fee are booked as *pending* credits: obligations, not money, because `deriveBalance` counts settled entries only. An admin settlement batch flips a merchant's pending share entries to `settled` and stamps them with the batch id; the platform fee of the same orders is recognised (settled) at the same moment. That status transition — `pending → settled`, plus the `settlementId` stamp — is the **one mutation the ledger ever allows**, and it exists because settlement does not move money, it *recognises* money that was already booked. Amounts, accounts and directions are immutable: settled money is never edited, only offset by new entries (see refunds). A merchant's **available balance is simply the derived settled balance** of `merchant:<id>` — settled shares minus settled payout debits and refund clawbacks — so there is no separate "available" field to keep in sync.

**Payouts.** A merchant requests a payout against that derived balance; an admin decides it **exactly once** (a second decision is a `409`). Approval posts one settled debit (`payout:<requestId>`) and re-checks the balance at decision time, not just at request time; rejection requires a note, which the merchant sees.

**Refunds — a plain, stated model.** Refunding an active order (admin only, exactly once) credits the customer's wallet with the **down payment plus the amounts of the installments already paid**. Paid late **penalties are NOT refunded** — a penalty was the price of paying late and stays earned; the confirm modal shows this line explicitly before anything executes. Unpaid installments are voided by the order becoming `refunded` (`usedCredit` counts active orders only, so all remaining credit is released at once). The merchant share and platform fee reverse according to their state at refund time: still **pending → voided** (`status → refunded`, the second allowed status transition — the money never counted anywhere); already **settled → clawed back** with a new offsetting settled debit on the same account, because settled history is offset, never rewritten. Every refund posting is keyed `refund:<orderId>:*`.

**Reconciliation.** `/admin/reconciliation` replays the system's own posting rules against the ledger and flags any disagreement — it invents no new rules, so a flag always means the books disagree with the code that wrote them: (a) every verified wallet top-up has settled wallet credit summing exactly to its amount; (b) every active/completed order's activation entries match its split — credit debit = financed total, merchant share = price − commission, fee = commission, share + fee = price; (c) every paid installment has its settled repayment entry, and a settled penalty entry if and only if a penalty was actually paid; (d) no idempotency key appears twice; (e) no wallet/merchant/platform account has a negative derived settled balance (`credit:*` accounts are debt trackers — negative by design, bounded by check (b) — and are excluded on purpose); (f) no verified payment intent is an orphan: each produced the postings its purpose requires. Unit tests prove detection by injecting a duplicated key, an orphan verified intent and a mutated amount into the store.

**DataTable + CSV.** One typed, generic `DataTable` component (client sorting, pagination with selectable page size, row selection with a bulk-action bar, empty state, loading skeleton, optional URL-synced sort/page) powers the admin orders table (with a bulk "settle merchant share for selected orders" action), the merchant orders table and the admin ledger explorer (account-type / ref-type / status / date-range filters). Exports are real data, not display: UTF-8 BOM for Excel, stable English header keys, raw integer Toman, ISO dates plus a Jalali column for orders — `GET /api/admin/export/orders|ledger` for admins, `GET /api/merchant/export/orders` scoped to the merchant's own orders.

## Phase 6: Merchant subscriptions, real-time notifications (SSE), AI document extraction

**Subscription model.** Merchants subscribe to a plan — Starter 490,000 Toman/mo at 6% commission, Pro 1,490,000 at 4%, Business 3,900,000 at 2.5% — administered at `/admin/plans` (price, names, commission, active flag) and managed by the merchant at `/merchant/subscription`. There is **no cron and no stored "current period" job**: expiry and renewal are *lazy*. A single `evaluateSubscription(merchantId, now)` runs on every merchant-panel read, admin list and checkout; all time-dependent functions take an explicit `now`, which is what makes the whole lifecycle unit-testable without fake timers. If an active subscription's period has ended (periods are half-open `[start, end)`), it either **auto-renews** — the plan price is charged against the merchant's derived settled balance under the idempotency key `subscription:<id>:renew:<oldPeriodEnd>`, the period extends from `max(oldEnd, now)` by 30 days, and the merchant is notified — or it flips to `expired` (also notified, exactly once). Checkout is **blocked** for a merchant whose subscription is expired at purchase time, with a localized error for the customer and a banner in the merchant panel.

**Pro-rating (plan change mid-period).** Changing plans never moves `periodEnd`. The unused part of the current period is credited at the price actually paid: `unusedCredit = floor(lastPricePaid × remainingDays / totalDays)` in whole UTC days, all integer Toman. `charge = max(0, newPrice − unusedCredit)` is debited (refType `subscription`); when the new plan is cheaper, the excess `unusedCredit − newPrice` is posted back as a settled **credit** (refType `subscription_credit`) instead of being silently kept. The merchant sees this exact quote — computed server-side by the same pure function (`src/lib/subscriptions.ts`) the posting path uses — before confirming. Purchases and changes can also go through the gateway: they reuse `PaymentIntent` with the purposes `subscription_purchase` / `subscription_change`, and a gateway plan change applies **the quote captured on the intent**, never a recomputation at callback time, so the merchant pays what the confirmation screen showed. A zero-charge gateway change applies immediately (there is nothing to pay).

**Commission snapshotting.** A plan change applies to *future* orders only. At purchase, the effective commission percent (from the merchant's active plan; the merchant record is only a fallback for a merchant with no subscription) is **snapshotted onto the order** (`Order.commissionPercent`), and activation plus the reconciliation replay both read the snapshot — history is never repriced. The fractional Business rate is exact in integer Toman: `commissionSplit` rounds the commission to the nearest Toman and gives the remainder to the merchant share, so `commission + merchantAmount === totalPrice` always holds.

**Notifications — why SSE, not WebSockets.** Notifications are strictly one-way (server → client), so the transport is **Server-Sent Events**: it runs over plain HTTP (works on serverless hosts where a long-lived WebSocket upgrade is not guaranteed), the browser's `EventSource` reconnects automatically, and it sits behind a small transport abstraction (`notify()` / `subscribeToNotifications()` in `src/server/notifications.ts`) so the transport can be swapped without touching the flows. **Persisted notification records are the source of truth** — SSE is only a live hint; a client that was offline simply reads the list (`GET /api/notifications`, `POST /api/notifications/read`). Records store both languages (`titleFa/titleEn/bodyFa/bodyEn`) because the reader's locale is unknown when the event fires. `GET /api/notifications/stream` sends the current unread count and the latest notifications immediately, then live events, with a 25-second heartbeat and cleanup on disconnect. Events: credit approved/rejected → customer; order created → merchant owner; settlement batch → merchant; payout approved/rejected → merchant; refund executed → customer + merchant; subscription auto-renewed/expired → merchant. The bell lives in all three panel headers with an animated unread badge.

**AI document extraction.** After uploading a national ID card in the credit wizard, the customer can run **Extract with AI** (`src/server/ai/client.ts`): an OpenAI-compatible chat-completions client (env `AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL`, read at call time, 20s timeout, typed `AiUnavailableError`) sends the stored image with a strict prompt demanding JSON `{fullName, nationalId, birthDate}` only. The reply is parsed and validated with Zod, and the extracted `nationalId` must pass the same Iranian checksum as manual entry (Phase 2) — if it fails, that one field is **dropped from the suggestion with a visible warning** rather than shown as fact (field-level honesty). The suggestion is a reviewable card: nothing is written into the form until the user clicks **Apply**, which prefills step 1 and jumps back to it for review. When the env is missing or the provider fails, the endpoint answers `503 { error: "ai_unavailable" }` and the wizard shows a fallback notice — manual entry is never blocked on the AI. Unit tests mock `fetch` for all four contract cases (success, invalid JSON, checksum drop, missing env). Real activation happens at deploy time (Phase 7) by setting the env vars on the host.

## Phase 7a: Prisma + Postgres (Neon) adapter — real persistence

**Why this phase exists.** The in-memory store loses everything on restart — acceptable for unit tests, fatal on serverless, where an instance can be recycled between two requests of the same flow. Phase 7a adds `PrismaDataStore` (`src/server/prisma-store.ts`) implementing the same `DataStore` contract over Postgres, so the deployed app runs on a real Neon database while the tests keep running against memory.

**The interface went async — honestly.** The original `DataStore` was synchronous, and Prisma cannot answer synchronously. A sync facade over an async database (write-behind caches, fire-and-forget queues) would fake exactly the guarantees the interface exists to provide — durability and idempotency — so the interface itself became async in Phase 7a: same methods, same semantics, `Promise` return types, `await` at call sites. `previewPlanChange`/`getPayoffQuote`-style pure functions stayed sync.

**Store selection.** `store.ts` exports the Prisma adapter when `DATABASE_URL` is set to a non-empty value, the in-memory store otherwise. The Prisma module is loaded lazily (dynamic `require` behind the check), so memory-mode runs — including the whole test suite — never load Prisma at all. Seed data lives in `src/server/seed-data.ts`, shared by both adapters, specifically so the adapter and the factory cannot form a runtime import cycle.

**Schema decisions** (`prisma/schema.prisma`, migration `0001_init`):
- **Money is `BigInt`.** Prisma `Int` is signed 32-bit (~2.1B) — a 100M-Toman credit limit plus aggregate ledger entries can approach that; `BigInt` is exact. The adapter converts `BigInt <-> number` at the boundary, which is lossless for any realistic amount (JS numbers are exact for integers up to 2^53).
- **Timestamps stay ISO strings** (the domain's format), so lexicographic order equals chronological order and list sorting matches the memory store exactly. The one `Date` in the domain (`User.createdAt`) is a `DateTime`.
- **Json columns for whole-aggregate payloads** — credit documents + admin decision, the order's installment schedule, a payment intent's plan-change quote, a settlement's entry-id list. They are always read and written with their parent row and never queried by inner fields; modelling them as tables would add joins without adding a single query.
- **Enums are strings**, character-identical to the domain unions — no mapping layer to drift.
- **Ledger idempotency is a database guarantee**: `idempotencyKey` has a unique constraint, and the adapter treats a unique violation on that key as an idempotent no-op (a concurrent poster won the race). Honest corollary: **multi-instance concurrency relies on DB unique constraints, not in-process locks** — the service layer's check-then-post is a fast path, the constraint is the guarantee. (The memory store, single-process by definition, keeps its in-process check.)

**Seeding.** The adapter lazily seeds an empty database on first use (memoized per process, race-tolerant), inserting exactly the memory store's seed: 3 demo users, 3 merchants, 10 products, 3 plans, 3 active subscriptions. `npm run db:seed` runs the same function explicitly; `npm run db:migrate` applies migrations (`prisma migrate deploy`).

**Verified end-to-end (Phase 7a).** Migration `0001_init` applied to the real Neon `qestino` project; seed counts confirmed by direct query (users 3, merchants 3, products 10, plans 3, subscriptions 3). A production-server smoke against the Prisma adapter — OTP login → credit approval (100M) → mock-gateway wallet top-up (5,000,000) → BNPL purchase → installment payment → admin settlement (4,608,000) — passed 15/15; after a full server restart the session, the wallet balance (3,128,000), the order and the paid installment were all still there (6/6 persistence checks). The same smoke against memory mode also passes 15/15, and all 115 unit tests stay green on the memory adapter.

## Phase 7b: Playwright E2E, performance measurement, showcase

**Suite design** (`e2e/`, `playwright.config.ts`). The suite runs against the **production build** (`next start`) in memory mode — empty `DATABASE_URL`, `DEMO_OTP=true`, mock payment provider — on a dedicated port, in a single worker, because the specs share one store on purpose: the centrepiece is one serial *money journey* (wizard → approval → top-up → purchase → installment payment) told across four specs. A setup project logs in once per role **through the API** and saves `storageState`; that keeps the OTP rate limit (3 requests / 10 min / phone) unspent, and only the login spec itself spends a UI login. Locators use the real Persian UI strings from `messages/fa.json`. Two environment facts worth knowing: the month buttons in the calculator render their count with Latin digits (`12 ماهه`) because that is how next-intl formats that message, and the suite's base URL must be `localhost`, not `127.0.0.1` — the payment callback redirects to the origin Next reports for the request (`http://localhost:<port>` regardless of the Host header), so the session cookie has to live on that origin.

**The bug the suite caught.** Two specs intermittently landed on the framework's “This page couldn't load” screen. Root cause, reproduced and stack-traced: the money `CountUp` eased its animation with an unclamped progress `p = (t - start) / 700`. A `requestAnimationFrame` timestamp is the *frame's* start time and can predate the `performance.now()` captured as `start`, making `p` slightly negative, the eased display amount slightly negative — and `formatMoney`'s non-negative assertion threw, crashing the page. It only fired when the frame timing lined up (a few ms in one direction or the other), which is exactly the class of bug unit tests with mocked timers did not see and a real browser did. Fix: clamp progress to `[0, 1]` in `CountUp`, plus a unit regression test that feeds a frame timestamp earlier than the start time. Full result after the fix: **10/10 E2E passing, 116/116 unit tests.**

**Performance** was measured, not estimated — per-route First Load JS from the chunks in each route's initial HTML, and a local Lighthouse run; both are reported with their environment caveats in *Performance* at the top of this README.

**Showcase polish.** Per-locale metadata is now generated per locale (title/description/Open Graph/Twitter basics follow the page's language), and the app has an SVG favicon in the brand palette (navy tile, teal wallet, gold coin).

## The installment engine (`src/lib/`)

Money rule: **amounts are always integer Toman — floats are never used for money.**

`buildSchedule({ principal, downPaymentPercent, months, feeRatePerMonth })`:

```
downPayment   = round(principal × downPaymentPercent / 100)
financedBase  = principal − downPayment
serviceFee    = round(financedBase × feeRatePerMonth × months)   (default rate: 2%/month)
financedTotal = financedBase + serviceFee
```

The financed total is split by integer division; the **last installment absorbs the rounding remainder**, guaranteeing `sum(installments) === financedTotal` exactly — the property the unit tests assert. Due dates are monthly; display converts them to Jalali for `fa` via `jalaali-js`.

`latePenalty({ dueDate, paidDate, installmentAmount, dailyPenaltyRate })`:
`penalty = floor(amount × rate × daysLate)` (default rate 0.1%/day), **capped at the installment amount** so a penalty can never exceed what was owed for that installment. Paying on time always yields 0.

Inputs are validated: non-integer or negative money, `months` outside 1–24, and down payments above 90% throw `RangeError`.

## Run it

```bash
npm install --legacy-peer-deps
cp .env.example .env.local   # DEMO_OTP=true for the demo login
npm run dev                  # http://localhost:3000  (redirects to /fa)
```

With `DATABASE_URL` empty or unset the app runs on the in-memory store — enough for the full demo and for both test suites. To run against real Postgres (Neon) instead:

```bash
# .env.local: set DATABASE_URL to the POOLED Neon connection URI
npm run db:migrate           # prisma migrate deploy
npm run db:seed              # idempotent — seeds only an empty database
npm run dev
```

End-to-end tests (they build and serve the production app themselves, in memory mode, on port 3217):

```bash
npm run test:e2e             # Playwright — 10 tests
```

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run test` | Vitest suite (116 tests: engine, ledger, services, components) |
| `npm run test:e2e` | Playwright suite (10 tests against the production build, memory mode) |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm run lint` | ESLint (Next core-web-vitals + TypeScript) |
| `npm run db:migrate` | Apply Prisma migrations to DATABASE_URL (`prisma migrate deploy`) |
| `npm run db:seed` | Seed an empty database with the demo data (idempotent) |

## Folder structure

```
prisma/              schema.prisma, migrations/0001_init, seed.ts
playwright.config.ts E2E config (production build, memory mode, port 3217)
e2e/                 auth.setup.ts (API login -> storageState), public /
                     auth / journey specs, shared constants
messages/            fa.json / en.json (next-intl catalogues)
src/
  app/
    [locale]/        layout (fonts, dir, providers), landing, login,
                     dashboard/ (+ credit wizard, installments panel),
                     merchant/ (+ orders, settlements/payouts),
                     admin/ (+ credit review queue and detail, orders,
                     settlements, ledger explorer, reconciliation)
    api/auth/        request-otp, verify-otp, me, logout
    api/credit/      draft (GET/PUT), submit, documents (POST/DELETE)
    api/admin/credit list, detail, decision
    api/admin/       settlements/settle, payouts (+ decision),
                     orders/[id]/refund, export/orders|ledger,
                     reconciliation
    api/merchant/    payouts (GET/POST), export/orders
    api/wallet       balance + entries (GET), topup (POST)
    api/payments/    callback (gateway return), mock-decision
    api/orders/      list/create, detail, pay-gateway (retry), pay-wallet,
                     payoff (early settlement)
    api/installments/ [orderId]/[index]/pay (wallet | gateway)

    globals.css      design tokens (light/dark)
  components/        header, calculator, login form, panel shells, toggles,
                     credit wizard, document uploader + crop, credit status
                     timeline, admin credit list/detail, wallet, shop grid,
                     product tiles, checkout, order actions, mock gateway,
                     DataTable (generic: sorting, pagination, selection,
                     bulk actions), admin/merchant orders tables, admin
                     ledger explorer, settlements views, payout form,
                     reconciliation view
  i18n/              routing, request config, navigation helpers
  lib/               money.ts, installments.ts, credit.ts (domain: national
                     code, documents, state machine), ledger.ts (derived
                     balances, idempotent posting), orders.ts (order state
                     machine, credit usage), settlements.ts (merchant
                     finance + refund breakdown) — all with tests;
                     ui-store.ts (Zustand)
  server/            store.ts (async DataStore interface + in-memory
                     implementation + adapter factory), prisma-store.ts
                     (Prisma/Postgres adapter), prisma.ts (lazy client
                     singleton), seed-data.ts (shared seed for both
                     adapters), store.ts also: merchants/products, ledger,
                     payment intents, orders, settlements, payout
                     requests), auth.ts (OTP + session),
                     guard.ts, credit.ts (credit service + API role guard),
                     installments-service.ts (installments read model:
                     derived rows, summary, payoff quotes, payment
                     history), installment-http.ts (error → HTTP mapping),
                     settlements.ts (settlement/payout/refund service),
                     settlement-http.ts, reconciliation.ts (invariant
                     checker), csv.ts (BOM CSV exports), order-rows.ts,
                     subscriptions.ts (lazy evaluation, pro-rated plan
                     changes, gateway application), subscription-http.ts,
                     notifications.ts (persisted records + SSE bus),
                     ai/ (OpenAI-compatible extraction client),
                     payments/ (provider interface, Zarinpal sandbox,
                     mock provider, payment/order/installment service)
  test/              Vitest setup
```

## Roadmap

- **Phase 2 (done):** Credit application wizard (multi-step form, draft auto-save) + document upload with crop + admin review queue with approve/reject decisions
- **Phase 3 (done):** Transaction ledger (derived balances, idempotent posting), wallet with gateway top-up, BNPL checkout, payment provider abstraction (Zarinpal sandbox + mock gateway) with failed-payment recovery
- **Phase 4 (done):** Customer installments panel — derived overdue state and live late penalties (never stored), installment payment from wallet/gateway, credit release by definition, early payoff
- **Phase 5 (done):** Merchant + admin operations — settlement batches (the ledger's one allowed status mutation), payout requests decided exactly once, refunds with pending-void / settled-clawback branches and penalties excluded, reusable DataTable with CSV export, and an on-demand reconciliation checker that replays the posting rules and flags tampering
- **Phase 6 (done):** Merchant subscriptions with lazy expiry + auto-renew and integer-Toman pro-rating (period end unchanged, commission snapshotted per order), real-time notifications over SSE (persisted records as source of truth), AI national-card extraction with checksum-validated suggestions and a manual-entry fallback
- **Phase 7a (done):** Prisma + Postgres (Neon) persistence adapter — async DataStore, BigInt money, DB-enforced ledger idempotency, lazy seeding; verified live against Neon incl. restart persistence
- **Phase 7b (done):** Playwright E2E suite (10/10 against the production build, incl. the full money journey), measured bundle sizes + a local Lighthouse baseline, showcase README, per-locale OG metadata + favicon — and one real bug found by the suite and fixed (unclamped `CountUp` animation frame rendering a negative amount)
- **Phase 7c (done):** Production deploy on Vercel + Neon (`DATABASE_URL` pooled, `DEMO_OTP`, mock payment provider), live verification of the full flow against the production database, and the live PageSpeed measurement above (Performance 99, desktop). Real AI activation remains an env-var step (`AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL`)

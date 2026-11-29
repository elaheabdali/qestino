# Qestino (قسطینو)

[![Live demo](https://img.shields.io/badge/live%20demo-qestino.vercel.app-0E7C7B)](https://qestino.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs&logoColor=white)](https://qestino.vercel.app)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://github.com/elaheabdali/qestino)
[![CI](https://github.com/elaheabdali/qestino/actions/workflows/ci.yml/badge.svg)](https://github.com/elaheabdali/qestino/actions/workflows/ci.yml)
[![Playwright E2E](https://img.shields.io/badge/E2E-10%20passing-brightgreen?logo=playwright&logoColor=white)](https://github.com/elaheabdali/qestino)
[![PageSpeed](https://img.shields.io/badge/PageSpeed%20Performance%20%28desktop%29-99-brightgreen)](https://qestino.vercel.app)

**Buy now, pay in installments.** Qestino is a BNPL installment-credit platform for the Iranian market with three role panels — customer, merchant and admin. Customers apply for credit in a four-step wizard (Iranian national-code checksum, document upload, optional AI extraction of the national card), buy from merchants with a wallet down payment and a transparent installment schedule, and pay installments or settle early; merchants sell on credit with zero collection risk, receive settlement batches and payouts against a derived balance, and subscribe to plans with pro-rated mid-period changes; admins review credit applications, run settlements and refunds, and watch a reconciliation page replay the ledger's posting rules and flag any disagreement. All money lives in an append-only, derived-balance ledger with idempotency keys enforced in Postgres; payments run through the Zarinpal sandbox (or an identical mock gateway offline), notifications stream in real time over SSE, and the app is fully bilingual FA/EN with RTL/LTR.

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

## Highlights

- **Money is derived, never stored** — balances are Σ settled credits − Σ settled debits over an append-only ledger; idempotency keys are unique-constrained in Postgres, so a replayed payment callback or a retried posting can never apply twice.
- **Installment engine in integer Toman** — 2%/month service fee, the last installment absorbs rounding, late penalty of 0.1%/day capped at the installment itself; overdue state and penalties are derived at read time, never stored.
- **Real credit rules** — approved limit = `min(requested, 6 × monthly income)`; the Iranian national-code checksum gates every application; admin rejection requires a reason.
- **Reconciliation that checks itself** — the admin reconciliation page replays the posting rules over the ledger and verifies six invariants, flagging any disagreement it finds.
- **Subscriptions without cron** — lazy expiry and auto-renewal evaluated at read time; mid-period plan changes are pro-rated by a pure function shared between the quote the merchant confirms and the posting that charges it.
- **Two stores, one contract** — Prisma + Neon Postgres (13 tables, money as `BigInt`) in production; the in-memory store behind the same async `DataStore` interface is what the unit tests and the Playwright suite run against.
- **Measured, not claimed** — production PageSpeed Insights (desktop): Performance **99**, Accessibility **96**, Best Practices **100**, SEO **100**; **140/140** unit tests and **10/10** Playwright E2E green; Vercel functions pinned to Frankfurt (`fra1`), the same region as the database (Phase 8).

## Security

- **Sessions** — HMAC-signed, httpOnly cookie (`SameSite=Lax`, `Secure` in production); OTP codes are HMAC-hashed at rest, expire in 2 minutes, allow 5 verification attempts and are rate-limited per phone.
- **Authorization** — every API route resolves the session and enforces its role server-side; ownership is checked in the service layer, so another customer's order id simply does not exist for you (404, never a leak).
- **Money safety** — a payment intent is verified at most once and every ledger posting carries a deterministic idempotency key (unique-constrained in Postgres): a replayed gateway callback credits nothing twice. Balances are derived, never stored, so there is no balance field to tamper with.
- **Headers (Phase 9)** — Content-Security-Policy, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a locked-down `Permissions-Policy`, and `X-Frame-Options: DENY` on every response (HSTS comes from the platform).
- **Input validation (Phase 9)** — every mutating API route parses its body with a Zod schema and answers a generic 400 on failure; nothing echoes internals.
- **Rate limits (Phase 9)** — payment initiation, credit submission and wallet operations are rate-limited per user on top of the OTP limits.
- **Proof, not promises** — 14 route-level security tests (duplicate callback, role gates, IDOR, amount validation, rate limiting) run in CI with the rest of the suite; see Phase 9 below.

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
| Vitest + React Testing Library | Engine, ledger, orders, subscriptions, notifications, AI client, server services, components, API security (Phase 9) — **140 tests** | **140/140 passing** |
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

## Phase 8: UX & perceived-performance overhaul — region fix, parallel queries, loading architecture, motion system, product photos

Phase 8 came out of a hands-on review of the **live** site by the owner. The headline complaint was that panel navigation felt *delayed* — clicks responded, but pages arrived with lag — alongside a UI that felt dry, missing `cursor: pointer` on clickable elements, static icons, and no loading states anywhere.

**Diagnosis — why the panels felt slow.** Three compounding causes, in order of impact:

1. **Region mismatch (the big one).** The Neon database lives in `aws-eu-central-1` (Frankfurt), but Vercel ran the server functions in its default US region. *Every* Prisma query was a transatlantic round trip (~80–100 ms before any work happened), and panel pages run several queries per render. Fix: a top-level `"regions": ["fra1"]` in `vercel.json`, which pins **all** server functions of the project to Frankfurt — the same region as the database. (The per-function `functions` glob form exists too; the top-level form is the current documented way to cover every App Router route at once.)
2. **Sequential awaits of independent queries.** Pages awaited independent store calls one after another — the wallet waited for its balance before even starting the ledger read; the orders page awaited one product/merchant lookup per order *inside a loop*; the installments page chained summary → rows → history → payoff products; the admin settlements page derived each merchant's finances serially. All of these are now `Promise.all` over the unique ids / independent reads (see the per-file list in the git history). The installments service itself also built rows one awaited round trip per installment — rows are now built concurrently, and each row's product + merchant lookups run together.
3. **No loading states.** With no `loading.tsx` anywhere, a navigation showed the *previous* page until the slowest query finished — the classic "feels delayed" pattern. Phase 8 adds a faithful skeleton for **every** route segment (23 `loading.tsx` files mirroring each page's real layout — the panel shell and sidebar stay put, only the content area pulses), plus in-page `Suspense` boundaries where a page mixes a fast shell with slow sections: the wallet's balance card and transaction history now stream in independently, and the shop grid streams under its static header. Skeletons are dependency-free CSS pulse, built from one shared `Skeleton` component set, and theme-aware via the design tokens.

**Interaction + motion system (one site-wide pass).**

- **Cursor rule, globally:** a base CSS layer gives `cursor: pointer` to buttons, links, `[role="button"]`, selects, `summary`, `label[for]` and checkbox/radio inputs, and `cursor: not-allowed` to disabled controls — no per-component edits.
- **Motion tokens:** `--motion-fast: 120ms` (hover feedback), `--motion-base: 200ms`, `--ease-out-soft`, defined in the theme. Two shared utilities: `.icon-pop` (icons inside a hovered link/button scale to 1.12) and `.card-lift` (clickable cards rise 2px with a soft shadow). Buttons transition on the fast token and press to `scale(.98)`; every focusable element gets one consistent `:focus-visible` ring. A `prefers-reduced-motion` block collapses the transitions/animations, and the Motion-based pieces check `useReducedMotion` individually.
- **Sidebar redesign:** the active item now carries a Motion `layoutId` pill that *slides* between items (plus an inline-start indicator bar that flips correctly in RTL), icons inherit the hover pop, nav items stagger in on first mount, the logo tile gets the brand gradient + ring, and the bottom of the sidebar is a user card — avatar initial, localized role label + role chip, phone number, and a logout button. Active detection is longest-prefix match, so `/dashboard/orders/123` highlights Orders, not Overview.
- **Page transitions:** an `[locale]/template.tsx` wraps every route — panels and public pages — in a 180 ms fade + 8 px rise, disabled under reduced motion.
- **Login:** three one-click demo-login buttons (customer / merchant / admin) that run the *real* OTP flow programmatically — request OTP → read the demo code from the response → verify → follow the server's redirect — each with its own loading spinner. And the misleading error is fixed: an unregistered number now gets its own localized message ("This number is not registered — use a demo account below") instead of the generic invalid-code text; rate limiting gets its own message too. (Open self-registration remains out of scope by design.)

**Landing.** Two new sections under the hero/calculator: a **products showcase** — real seeded products with photos, linking into `/shop/[id]` — and a **three-panels** section with one card per role (feature bullets, link to login). Both use scroll-reveal (`whileInView`) and the existing tokens only; no new colors or fonts.

**Product photos.** Products previously rendered as gradient icon tiles. Each of the 10 seeded products now has a real, fitting Unsplash photo (`images.unsplash.com`, `?auto=format&fit=crop&w=900&q=70`), and **every URL was curl-verified to return HTTP 200 before it was used**. The data path: `imageUrl` on the `Product` domain type → Prisma schema + migration `0002_product_images` (offline `migrate diff`, same pattern as `0001`) → seed data → both store adapters. Because the live database was already seeded, a one-off update script was run through the Neon tunnel to backfill `imageUrl` for all 10 live products by their stable ids — verified afterwards with a read-only query: **10/10 products have a non-null `imageUrl`**. On the config side: this project has **no Content-Security-Policy** (checked — nothing to extend), so only `images.remotePatterns` for `images.unsplash.com` was added to `next.config.ts`. In the UI, a `ProductImage` component renders the photo with `next/image` (card 4:3 with a soft hover zoom, large hero, and 40 px thumbnails in order and installment rows) and falls back to the exact previous icon tile if the image errors — a dead URL can never break a card. The fallback decision is a pure function (`resolveProductVisual`) with unit tests.

**Measured locally** (production build, memory store, warm, `curl` TTFB/total — single samples on a shared VM, so treat the panel numbers as ±noise): `/fa` 6.8 → 6.5 ms, `/fa/login` 6.9 → 6.0 ms, `/fa/dashboard` 26.3 → 22.9 ms, `/fa/dashboard/wallet` 24.8 → 32.6 ms, `/fa/dashboard/installments` 22.8 → 25.0 ms. Local numbers **cannot** show the real win: with an in-memory store there are no database round trips to parallelize or co-locate, so what dominates locally is React render time (and the wallet/installments pages now render *more* — streamed sections and photo thumbnails). The region fix and the parallel queries pay off against the real Frankfurt database in production, where each removed or co-located round trip was worth ~80–100 ms. Gates: **119/119 unit tests** (116 + 3 new for the image fallback), **10/10 Playwright E2E**, build + typecheck clean, lint clean (one known font `<link>` warning).

## Phase 9: hardening + professional polish — security headers, validation, rate limits, security tests, CI, completeness

Phase 9 is a hardening pass: nothing about the product changed, everything about its trustworthiness did.

**Security headers.** `next.config.ts` now sends five headers on every response (`headers()` on `/:path*`): a Content-Security-Policy, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`, and `X-Frame-Options: DENY`. Before this phase the live site sent only the platform's HSTS. The CSP is as tight as the app allows: `default-src 'self'`, `frame-ancestors 'none'`, `base-uri`/`form-action` pinned to self, images from self + data:/blob: + `images.unsplash.com`, fonts from Google Fonts, `connect-src 'self'` (API + the SSE stream). `script-src` keeps `'unsafe-inline'` — the App Router streams inline bootstrap payloads and nonce-based CSP needs per-request middleware wiring this app does not have yet; the trade-off is written down in the config, not hidden. Verified against the production build: landing, shop and login render 200 with the header present.

**Input validation — audited all 40 API routes.** Every route that accepts a body already parsed it with a Zod schema (`safeParse` → generic `400 { error: "invalid_body" }`), either in the route or in the service layer; GET-only and body-less routes take no input to validate, and the one significant query parameter (the admin queue's `status`) was already checked against its enum. Three places deviated and were fixed: (1) the gateway-retry route silently defaulted a malformed body — a sent body must now be valid JSON matching the schema or it is a 400 (an absent body still defaults, as the client contract allows); (2) `POST /api/notifications/read` used a schema-level `.catch({})` that silently rewrote a malformed body into "mark everything read" — exactly the quiet coercion validation exists to prevent, now a 400; (3) the payment callback's `Authority` lookup key is now length-bounded before it touches the store.

**Rate limiting.** OTP already had its own store-backed limiter; Phase 9 adds a small shared fixed-window limiter (`src/server/rate-limit.ts`) to the money-moving endpoints: wallet top-up (10/10 min per user), checkout start (10/10 min), gateway retry / wallet down payment / payoff (10/10 min), installment payment (20/10 min), credit submission (5/hour), merchant payout requests and subscription purchase/change (10/10 min per merchant) — all far above honest usage, all answering `429 { error: "rate_limited" }` with a `Retry-After` header. The module is honest about its limit: counters are per-process memory, so on serverless the effective cap is limit × live instances — a best-effort brake behind the real guarantees (idempotency, derived balances), with the same interface ready to be backed by a shared store.

**Money-flow security tests.** 14 new route-level tests (`src/app/api/security.test.ts`) exercise the real handlers with genuine HMAC session cookies against the memory store and mock gateway: a duplicated payment callback credits the wallet exactly once (one ledger entry, both hits redirect as success); a customer session on an admin endpoint gets 403 and no session gets 401; a merchant session on the customer top-up endpoint gets 403; a second customer cannot read, installment-pay or pay off the first customer's order (404 on all three, order and wallet verified untouched); zero, negative and non-numeric top-up amounts and an out-of-range down payment all get 400; and the top-up rate limit lets 10 starts through and answers the 11th with 429. **No test exposed a bug** — every attack was already rejected by the role gates, ownership checks and validation built in earlier phases; the fixes above were about silent coercion, not open holes. (7 more unit tests cover the limiter itself.)

**CI.** `.github/workflows/ci.yml` runs on push/PR to main: checkout → Node 20 (npm cache) → `npm ci` → typecheck → lint → unit tests → production build → Playwright Chromium → E2E against the built app in memory mode (the Playwright config boots its own server; no secrets needed). `npm audit --audit-level=high` runs as an advisory step (`continue-on-error`) so a registry outage can't block the pipeline. The static tests badge at the top of this README was replaced by the real CI badge.

**Professional completeness.** Branded, localized 404s: `[locale]/not-found.tsx` (with the documented next-intl `[...rest]` catch-all so unmatched paths actually reach it), a bilingual root `not-found.tsx` for paths outside any locale, a localized `[locale]/error.tsx` boundary and a self-contained `global-error.tsx`. `robots.ts` allows the public surface and disallows `/api` and the panel paths; `sitemap.ts` lists the public routes × both locales, product pages included. New **Terms** and **Privacy** pages (FA + EN) describe the product's real rules — including the actual fee/penalty math — and carry an explicit demo disclaimer (sandbox payments, no real money, seeded accounts); both are linked from the landing footer. An MIT `LICENSE` (© 2026 Elahe Abdali) was added. The two generic Phase 8 stock photos were replaced with exact appliance shots — a front-load washing machine and a Philips air fryer (the seeded product *is* a Philips air fryer) — both curl-verified HTTP 200 at the standard parameters, visually inspected, seeded, and backfilled into the live Neon database through the tunnel (verified 10/10 products carry the new URLs). An accessibility audit of the landing, login, shop and panel pages found the codebase already labeled almost everywhere (icon buttons, form inputs, product alts, contrast tokens all pass AA); the two real gaps were fixed: the admin payout-note input gained an `aria-label`, and the notification bell toggle now reports `aria-expanded`/`aria-haspopup`.

**One honest caveat, pre-existing:** `notFound()` responses in this app stream with HTTP 200 instead of 404 — the Phase 8 `loading.tsx` Suspense shells flush before `notFound()` throws, and the status is already on the wire. This predates Phase 9 (verified on the live Phase 8 build: a nonexistent product URL returns 200 there too); paths that match no route at all still hard-404 via the root fallback. Fixing it would mean giving up the streaming loading UX, so it is documented here rather than silently traded away.

Gates: **140/140 unit tests** (119 + 21 new: 7 limiter + 14 security), **10/10 Playwright E2E**, build + typecheck clean, lint clean (one known font `<link>` warning).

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
- **Phase 8 (done):** UX & perceived-performance overhaul — Vercel functions pinned to `fra1` (the database's region), parallelized panel queries, `loading.tsx` skeletons for every segment + in-page Suspense, a site-wide cursor/motion system, sidebar redesign, page transitions, one-click demo login, a richer landing (product showcase + three panels), and verified product photos with a live-DB backfill
- **Phase 9 (done):** Hardening + professional polish — security headers on every response, a 40-route input-validation audit (3 silent-coercion fixes), rate limits on money-moving endpoints, 14 route-level money-flow security tests, GitHub Actions CI, branded localized 404/error pages, robots + sitemap, Terms & Privacy pages, MIT license, exact appliance photos for the washer and air fryer (seed + live DB), and an accessibility audit with its two gaps fixed

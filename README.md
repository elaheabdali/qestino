# Qestino (قسطینو)

**Buy now, pay in installments.** Qestino is a BNPL (buy-now-pay-later) credit platform for the Iranian market: customers get shopping credit and a transparent installment schedule, merchants sell on credit and receive settlements, and admins review credit applications and reconcile the money. This repository currently contains **Phases 1–5** (foundation + credit applications + ledger/wallet/BNPL checkout + installments panel + merchant/admin operations) — see the roadmap below.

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

**Persistence:** Phase 1 uses an in-memory store behind a clean `DataStore` interface (`src/server/store.ts`). A Prisma + Postgres (Neon) implementation will replace it in a later phase without changing routes or UI.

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

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run test` | Vitest suite (engine + calculator) |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm run lint` | ESLint (Next core-web-vitals + TypeScript) |

## Folder structure

```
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
  server/            store.ts (DataStore: + merchants/products, ledger,
                     payment intents, orders, settlements, payout
                     requests), auth.ts (OTP + session),
                     guard.ts, credit.ts (credit service + API role guard),
                     installments-service.ts (installments read model:
                     derived rows, summary, payoff quotes, payment
                     history), installment-http.ts (error → HTTP mapping),
                     settlements.ts (settlement/payout/refund service),
                     settlement-http.ts, reconciliation.ts (invariant
                     checker), csv.ts (BOM CSV exports), order-rows.ts,
                     payments/ (provider interface, Zarinpal sandbox,
                     mock provider, payment/order/installment service)
  test/              Vitest setup
```

## Roadmap

- **Phase 2 (done):** Credit application wizard (multi-step form, draft auto-save) + document upload with crop + admin review queue with approve/reject decisions
- **Phase 3 (done):** Transaction ledger (derived balances, idempotent posting), wallet with gateway top-up, BNPL checkout, payment provider abstraction (Zarinpal sandbox + mock gateway) with failed-payment recovery
- **Phase 4 (done):** Customer installments panel — derived overdue state and live late penalties (never stored), installment payment from wallet/gateway, credit release by definition, early payoff
- **Phase 5 (done):** Merchant + admin operations — settlement batches (the ledger's one allowed status mutation), payout requests decided exactly once, refunds with pending-void / settled-clawback branches and penalties excluded, reusable DataTable with CSV export, and an on-demand reconciliation checker that replays the posting rules and flags tampering
- **Phase 6:** Merchant subscriptions with pro-rating, WebSocket notifications, AI document extraction
- **Phase 7:** E2E suite, performance measurement, production deploy, demo polish

# Qestino (قسطینو)

**Buy now, pay in installments.** Qestino is a BNPL (buy-now-pay-later) credit platform for the Iranian market: customers get shopping credit and a transparent installment schedule, merchants sell on credit and receive settlements, and admins review credit applications and reconcile the money. This repository currently contains **Phases 1–2** (foundation + credit applications) — see the roadmap below.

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
                     dashboard/ (+ credit wizard), merchant/,
                     admin/ (+ credit review queue and detail)
    api/auth/        request-otp, verify-otp, me, logout
    api/credit/      draft (GET/PUT), submit, documents (POST/DELETE)
    api/admin/credit list, detail, decision

    globals.css      design tokens (light/dark)
  components/        header, calculator, login form, panel shells, toggles,
                     credit wizard, document uploader + crop, credit status
                     timeline, admin credit list/detail
  i18n/              routing, request config, navigation helpers
  lib/               money.ts, installments.ts, credit.ts (domain: national
                     code, documents, state machine) — all with tests;
                     ui-store.ts (Zustand)
  server/            store.ts (DataStore), auth.ts (OTP + session), guard.ts,
                     credit.ts (credit service + API role guard)
  test/              Vitest setup
```

## Roadmap

- **Phase 2 (done):** Credit application wizard (multi-step form, draft auto-save) + document upload with crop + admin review queue with approve/reject decisions
- **Phase 3:** Transaction ledger, wallet, BNPL checkout, Zarinpal sandbox + failed-payment recovery
- **Phase 4:** Customer installments panel — Jalali due dates, late penalties, installment payment
- **Phase 5:** Merchant + admin panels — settlements, refunds, DataTable with CSV export, reconciliation
- **Phase 6:** Merchant subscriptions with pro-rating, WebSocket notifications, AI document extraction
- **Phase 7:** E2E suite, performance measurement, production deploy, demo polish

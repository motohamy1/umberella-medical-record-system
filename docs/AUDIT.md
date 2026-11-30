# Umbrella Clinic Platform — Phase 0 Audit (`docs/AUDIT.md`)

> **Date:** 2026-11-29  
> **Scope:** Full codebase audit against `AGENT_BRIEF.md` (v2 direction) and `PROJECT_REFERENCE.md`.  
> **Rule:** Read-only audit. No source code, schema, or config files were modified.

---

## 1. Executive Summary

The repository (`umbrella-system`, Next.js 16.4.6 App Router + TypeScript 5 + Tailwind v4 + Neon Postgres/Auth) has a **strong visual/UI foundation** (design tokens, 8-tab Patient Clinical Workspace, D3 clinical timeline, and an existing Service 1 registration/2D wave-queue schedule workspace), **but it is not production-ready** and has significant architectural drift from `PROJECT_REFERENCE.md` and `AGENT_BRIEF.md`:

1. **Database vs. local file split-brain:** Almost every repository and compliance function falls back to or writes directly to `.data/store.json` (`src/data/db.ts`) and `.data/ocr_sessions.json`. This breaks completely on Vercel serverless.
2. **RLS is defined in SQL but completely inactive at runtime:** `app.current_org_id` is **never set** anywhere in `src/`, and `organizations`, `memberships`, and `invites` have `ENABLE ROW LEVEL SECURITY` with **zero policies**.
3. **Missing scripts and zero tests on disk:** `.gitignore` ignores `scripts/*` (except `generate-tokens.mjs`), `tests/`, and `docs/` (except `docs/design/tokens.json`). As a result, `scripts/guards.mjs`, `scripts/migrate.mjs`, `scripts/db-reset.mjs`, `scripts/seed-demo.mjs`, and the entire `tests/` directory **do not exist** in the workspace, breaking `npm run lint`, `npm run test`, and `npm run db:migrate`.
4. **Hardcoded single-clinic / OB-GYN / payment assumptions:** `clinic-obgyn`, `org-nile`, `track-pregnancy`, `17:00–21:00` hours, and cash/wallet payment collection are wired directly into `ScheduleWorkspace.tsx`, `defaultClinicConfig.ts`, `repository.ts`, `actions.ts`, and `schema.sql`.
5. **Simulated integrations:** WhatsApp/Telegram adapters (`src/data/messagingAdapters.ts`), password reset (`reset-password/page.tsx`), and role resolution (`email.includes('patient')`) are stubs/mocks.

---

## 2. Inventory: What Works vs. Demo-Only vs. Broken

### 2.1 Exists & Works (Keep / Evolve)
| Area | Files | Notes |
|---|---|---|
| **Design token pipeline** | `docs/design/tokens.json`, `scripts/generate-tokens.mjs`, `src/styles/tokens.generated.{css,ts}` | Clean single source of truth; works with Tailwind v4. |
| **Shared UI primitives & cards** | `src/components/primitives/*`, `src/components/cards/*`, `src/components/overlays/*`, `src/components/state/*` | Well-structured, tactile design system; reusable for v2 day board & onboarding. |
| **Medical record workspace (keep as-is per §2)** | `src/components/patient/PaperPatientWorkspace.tsx`, `VisitsTabView.tsx`, `MedicationsTabView.tsx`, `LabsTabView.tsx`, `ImagingTabView.tsx`, `AllergiesTabView.tsx`, `GeneticsTabView.tsx`, `AIAnalyticsTabView.tsx`, `src/components/timeline/*` | Keep intact per brief; only decouple hardcoded `org-nile` fallbacks where needed. |
| **Existing wave-queue scheduling engine** | `src/modules/registration/scheduleEngine.ts`, `src/components/registration/VerticalDayTimeline.tsx`, `SmartBookingModal.tsx`, `VisitCyclesModal.tsx` | Valuable asset! Already supports 2D hour waves, drag/move/resize magnetic ripple, urgent buffers, and multi-step visit cycles. Can be generalized into the v2 Scheduling Engine (`waves` mode) instead of rewriting from scratch. |
| **Unified clinic shell** | `src/app/(clinic)/clinic/page.tsx`, `src/components/clinic/ClinicNotchNavbar.tsx`, `PatientsWorkspace.tsx` | Already unified under tabs (`schedule`, `patients`, `intake`) defaulting to Arabic. |
| **Copy decks (EN/AR)** | `src/i18n/en.ts`, `src/i18n/ar.ts`, `src/i18n/index.ts` | Good bilingual base (~580 lines each), though missing persistence and root `dir`/`lang` sync. |
| **Compliance utilities** | `src/lib/compliance.ts` | Useful Egypt PDPL 151/2020 masking and hash-chain logic, but must move persistence from `.data/store.json` to Postgres. |

### 2.2 Demo-Only / Simulated (Must Be Replaced for v2)
| Area | Files | Issue |
|---|---|---|
| **Messaging adapters** | `src/data/messagingAdapters.ts` | 100% mocked. Never calls Meta or Telegram APIs; returns fake `wamid.` / `tg_msg_` IDs and `deliveryStatus: 'delivered'`. Hardcodes `"Dr. Tarek"` in `lab_ready` template (lines 42–43). |
| **AI Receptionist Drawer** | `src/components/registration/AIReceptionistDrawer.tsx` | Local demo drawer calling `sendReceptionistBotTurnAction`; hardcodes feminine OB/GYN Arabic greeting (`"قولي اسم المريضة"`, line 40). |
| **Auth role resolution** | `src/lib/auth/role.ts` | Temporary heuristic `email.toLowerCase().includes('patient')`. Must be replaced by DB `memberships` lookup. |
| **Password reset** | `src/app/(auth)/reset-password/page.tsx` | Client-side mock (`setSent(true)`); makes zero API calls; hardcodes `locale` to `'en'` and placeholder `doctor@nilecare.clinic`. |
| **Signed media route** | `src/app/api/media/imaging/route.ts`, `src/lib/signedAccess.ts` | Serves files from `public/` (publicly exposed!) and falls back to hardcoded secret `'umbrella-clinical-imaging-secret-key-2026'`. |
| **Compliance & FHIR modals** | `src/components/compliance/ComplianceCenterModal.tsx`, `src/components/fhir/FHIRInteroperabilityModal.tsx` | Persist/read via local store fallback. |

### 2.3 Broken / Missing Today
| Area | Impact | Root Cause |
|---|---|---|
| **`npm run lint` / `npm run guards`** | **Fails immediately** | `scripts/guards.mjs` does not exist on disk (ignored by `.gitignore`). |
| **`npm run db:migrate`, `db:reset`, `seed:demo`** | **Fail immediately** | `scripts/migrate.mjs`, `db-reset.mjs`, `seed-demo.mjs` do not exist on disk. |
| **`npm run test` / `npm run test:e2e`** | **0 tests exist** | `tests/` directory does not exist (ignored by `.gitignore`). |
| **Postgres RLS isolation** | **Silent security failure** | `app.current_org_id` is never set by `src/data/db.ts` or any repository call. `organizations`, `memberships`, `invites` have RLS enabled with **no policies**. |
| **Root `lang` & `dir` for i18n** | **Broken LTR/RTL sync** | `src/app/layout.tsx` hardcodes `<html lang="en">`. Locale is held in local React `useState` per page instead of a persisted user/cookie preference. |
| **Production layout leak** | **Console/network errors in prod** | `src/app/layout.tsx:31` unconditionally loads `<script src="http://localhost:8400/live.js"></script>`. |
| **Unprotected `/dev/*` routes** | **Prod data exposure** | `src/app/dev/data/page.tsx` and `src/app/dev/gallery/page.tsx` lack `NODE_ENV === 'production'` 404 guards and are excluded from `src/proxy.ts` auth matcher. |

---

## 3. Hardcoded OB/GYN & Single-Clinic Assumptions

Every location where OB/GYN, pregnancy, a single organization (`org-nile`), a single clinic (`clinic-obgyn`), or fixed clinic hours are hardcoded:

| File | Lines | Hardcoded Assumption |
|---|---|---|
| `src/components/clinic/ScheduleWorkspace.tsx` | 68 | `const activeClinicId = 'clinic-obgyn';` |
| `src/modules/registration/defaultClinicConfig.ts` | 15–28 | `id: 'clinic-obgyn'`, `orgId: 'org-nile'`, `startHour: 17`, `endHour: 21`, `urgentBufferMinPerHour: 10`, `maxUrgentPerHour: 2`, `maxMedRepsPerDay: 2` |
| `src/modules/registration/defaultClinicConfig.ts` | 35–121, 142–147 | `track-pregnancy`, `track-obgyn-standard`, `pcs-fatma-preg`, `pcs-nour-preg`, all demo blocks bound to `org-nile` / `clinic-obgyn` / `track-pregnancy` |
| `src/data/schema.sql` | 370–382 | `clinics` table conflates org/branch/provider (`doctor_name`, `specialty`, `start_hour DEFAULT 17`, `end_hour DEFAULT 21`) — single-doctor, single-branch, uniform daily hours |
| `src/data/repository.ts` | 396, 627, 852, 996, 1365, 1582, 1738, 1811, 1984, 2065, 2179, 2329, 2340, 2351, 2391 | 15 hardcoded `'org-nile'` fallbacks instead of resolving `org_id` from authenticated session/membership |
| `src/data/actions.ts` | 263, 285, 300 | Hardcoded `orgId: 'org-nile'` |
| `src/components/patient/VisitsTabView.tsx` | 800 | Hardcoded `orgId: 'org-nile'` |
| `src/modules/questionnaire/types.ts` | 6 | Hardcoded union `type IntakeTemplateId = 'general' \| 'obgyn' \| 'pediatrics' \| 'chronic'` (should be data-driven specialty templates) |
| `src/modules/questionnaire/engine.ts` | 127 | Hardcoded `templateId: 'obgyn'` branch |
| `src/components/clinic/SmartIntakeWorkspace.tsx` | 191 | Hardcoded `{ id: 'obgyn', label: p.intakeTplObgyn }` |
| `src/components/registration/AIReceptionistDrawer.tsx` | 40 | Hardcoded feminine Arabic `"قولي اسم المريضة"` |
| `src/data/messagingAdapters.ts` | 42–43 | Hardcoded `"Dr. Tarek"` / `"د. طارق"` |
| `src/app/(auth)/reset-password/page.tsx` | 61 | Hardcoded placeholder `doctor@nilecare.clinic` |

---

## 4. Everything to Delete / Disable per `AGENT_BRIEF.md` §2 (OUT)

### 4.1 Patient Login / Patient Portal / Patient Accounts
**Files to delete:**
- `src/app/(patient)/patient/page.tsx` (and `src/app/(patient)/` route group)
- `src/components/patient/home/HealthSnapshotCard.tsx`
- `src/components/patient/home/MyCarePlanCard.tsx`
- `src/components/patient/home/NextUpCard.tsx`
- `src/components/patient/home/QuickLogCard.tsx` (and `src/components/patient/home/` directory)
- `src/lib/auth/role.ts` (replace with server-side `memberships` role resolution for staff only)

**Routes, middleware, actions & repository methods to remove/update:**
- `src/proxy.ts`: remove `/patient/:path*` from `config.matcher`.
- `src/app/auth/callback/page.tsx` & `src/app/(auth)/login/actions.ts`: remove patient redirect branching; always route authenticated staff to `/clinic` (or `/onboarding` if no org).
- `src/data/actions.ts` & `src/data/repository.ts`: remove `fetchPatientHomeDataAction` / `getPatientHomeData`, `recordPatientObservationAction` / `recordPatientObservation`, `recordPatientMedicationTakenAction` / `recordPatientMedicationTaken`, `fetchPatientQueueTrackerAction`, `fetchPatientFamilyMembersAction`, `sendPatientInvite`.
- `src/data/schema.sql` (via migration):
  - Remove `'patient'` from `memberships.role` CHECK constraint.
  - Drop `patients.user_id` column (patients never have auth accounts).
  - Remove patient-portal RLS policies (keep staff org-scoped RLS).
- `src/i18n/en.ts` & `src/i18n/ar.ts`: remove `patientHome` namespace and `roles.patient`.

### 4.2 Payments, Cash Ledger, Receipts & Collection UI
Keep **only** informational `price_egp` (formerly `feeEgp`) on visit types so the bot/staff can quote the fee.

**Code & UI to remove:**
- `src/modules/registration/types.ts`: remove `PaymentStatus` type, `CashLedgerSummary` interface, `paymentStatus` field on `ClinicDayBlock`, and `cashLedger` field on `RegistrationHubSnapshot`.
- `src/modules/registration/scheduleEngine.ts`: remove `computeCashLedger()` (lines 835–868).
- `src/modules/registration/repository.ts`: remove `checkInAndCollectPayment()` (lines 495+) and all `paymentStatus` / `cashLedger` logic; replace check-in with pure `checkInAppointment()` (status → `arrived`).
- `src/data/actions.ts`: remove `checkInAndCollectPaymentAction` (lines 1254+) and `paymentStatus` param from booking actions.
- `src/components/clinic/ScheduleWorkspace.tsx`: remove cash ledger summary cards (lines 646–664) and `paid_cash` / `paid_wallet` check-in buttons (lines 599–607); replace with a single "Check in / Arrived" button.
- `src/components/registration/SmartBookingModal.tsx`: remove `paymentStatus` dropdown (`paid_cash`, `paid_wallet`, `unpaid`) (lines 57, 329–335); display visit fee as read-only info only.
- `src/data/schema.sql` (via migration): drop `payment_status` column from `clinic_day_blocks` (and do not include payment columns on the new `appointments` table).
- `src/i18n/en.ts` & `src/i18n/ar.ts`: remove `paidCash`, `paidWallet`, and cash ledger copy strings.

---

## 5. Production Blockers & Repo Hygiene

| # | Blocker | Severity | Location | Required Fix (Milestone) |
|---|---|---|---|---|
| 1 | **Local JSON persistence** (`.data/store.json`, `.data/ocr_sessions.json`) | **Critical** | `src/data/db.ts`, `src/data/repository.ts`, `src/modules/registration/repository.ts`, `src/lib/compliance.ts`, `src/app/api/ocr-session/route.ts` | Remove all `fs` store reads/writes; migrate 100% to Postgres + object storage (M1). |
| 2 | **RLS inactive + missing policies** | **Critical** | `src/data/schema.sql`, `src/data/db.ts` | Wrap DB access in a tenant-scoped transaction helper that executes `SELECT set_config('app.current_org_id', $1, true)` using a non-superuser DB role + `FORCE ROW LEVEL SECURITY`; add policies for `organizations`, `memberships`, `invites` (M1/M2). |
| 3 | **Unauthenticated API & `/dev` routes** | **Critical** | `src/app/api/ocr-session/route.ts`, `src/app/dev/data/page.tsx`, `src/app/dev/gallery/page.tsx` | Require staff session on `/api/ocr-session`; return `notFound()` in `/dev/*` when `NODE_ENV === 'production'` (M1). |
| 4 | **Hardcoded signing secret & public imaging files** | **High** | `src/lib/signedAccess.ts`, `src/app/api/media/imaging/route.ts` | Fail fast if `SIGNED_MEDIA_SECRET` is unset in prod; move private files out of `public/` into private object storage (M1/M8). |
| 5 | **Mock password reset & fragile role check** | **High** | `src/app/(auth)/reset-password/page.tsx`, `src/lib/auth/role.ts` | Wire real Neon Auth / Better Auth password reset + OTP; resolve roles from `memberships` table (M1/M4). |
| 6 | **Missing scripts, missing tests, broken `.gitignore`** | **High** | `.gitignore`, `scripts/`, `tests/` | Un-ignore `docs/`, `scripts/`, `tests/`; restore migration/seed/guard scripts; add Vitest + Playwright + RLS tests in GitHub Actions CI (M1). |
| 7 | **Stray dev script in `RootLayout`** | **High** | `src/app/layout.tsx:31` | Remove `<script src="http://localhost:8400/live.js">` (M1). |
| 8 | **Repo hygiene** | **Medium** | `.tmp-projects.json`, `bun.lock` + `package-lock.json`, `README.md` | Delete `.tmp-projects.json`, pick one package manager/lockfile, replace boilerplate `README.md` (M1). |
| 9 | **Missing observability, rate limiting, backups** | **Medium** | Infra / API routes | Add Sentry (errors), Upstash Redis rate limiting on auth & webhooks, structured JSON logging, and Neon PITR/backup restore verification (M8). |
| 10 | **Legal / Egypt PDPL 151/2020 gate (D10)** | **Gate** | Compliance | No real patient data until legal review, consent capture on bot, retention/deletion workflows, and hosting region sign-off are complete (M8). |

---

## 6. Discrepancies Found in `AGENT_BRIEF.md` (For Owner Clarification)

1. **Stack mismatch (§3.2):** `AGENT_BRIEF.md` says *"evaluate the current stack (Next.js + Supabase/Postgres + Vercel)"*. The actual codebase uses **Neon Postgres + Neon Auth (`@neondatabase/auth` + `@neondatabase/serverless`)**, NOT Supabase. `docs/STACK.md` evaluates keeping Neon vs. migrating to Supabase.
2. **Phone + OTP signup (§10):** Neon Auth's managed Phone Number plugin is primarily designed for **existing-user sign-in** via a `send.otp` webhook and requires an external SMS gateway (and in Egypt, NTRA sender-ID registration takes 2–4 weeks). Recommend clarifying whether M4 onboarding starts with **Email/Password + Google + optional WhatsApp/Telegram OTP** while SMS gateway registration runs in parallel.
3. **Existing `scheduleEngine.ts`:** The brief treats scheduling as greenfield, whereas `src/modules/registration/scheduleEngine.ts` already implements wave-queue + visit-cycle logic. Keeping and refactoring it saves ~1–2 weeks in M3.
4. **Medical records scope vs. `Contact` vs. `Patient`:** `AGENT_BRIEF.md` says keep medical-record tabs as-is, AND introduces `contacts` (pre-visit) vs. `patients` (created after `completed` visit). This is clean and compatible — `appointments` simply links to `contact_id` (required) and `patient_id` (nullable until created).

# PROJECT REFERENCE — Umbrella Clinic Platform (v2)

> **M8 Update (2026-11-30):** Added official Meta WhatsApp Business Cloud API Adapter, Production Hardening, and Pilot Launch Readiness (`drizzle/0008_m8_whatsapp_and_compliance.sql`, `src/modules/channels/whatsapp.ts`, `/api/webhooks/whatsapp/[accountId]`, `src/lib/{crypto,rateLimit,logger}.ts`, `/privacy`, `docs/PILOT_CHECKLIST.md`, `tests/unit/m8-hardening.test.ts`). Supports `X-Hub-Signature-256` verification, Meta `GET` challenge, 24h interactive replies & approved Utility templates, AES-256-GCM channel credential encryption, Upstash/sliding-window webhook rate limiting, structured redacted logging, Egypt PDPL Law 151/2020 `/privacy` policy, and contact anonymization on request.
>
> **M7 Update (2026-11-30):** Added Contact → Patient File Flow, Cost-Controlled Reminders, and Clinic Insights Suggestions (`drizzle/0007_m7_reminders_and_insights.sql`, `src/modules/insights/{analytics,service,actions}.ts`, `/api/cron/reminders`, `CompletedVisitFilePrompts.tsx`, `ClinicInsightsCard.tsx`, `tests/unit/m7-insights.test.ts`). Only completed visits with no existing patient file trigger the "Create a file?" prompt (no-shows never create files), reminders are capped at 1 per appointment by default, and duration/no-show/busiest-day insights never auto-mutate config without explicit consent.
>
> **M6 Update (2026-11-30):** Added Real-Time Disruptions, Data-Driven Rules Engine, Autonomy Enforcement, Pending Approvals, and 10-Min Undo (`drizzle/0006_m6_disruptions_and_rules.sql`, `src/modules/automation/{rulesEngine,disruptions,actions}.ts`, `src/components/clinic/DisruptionsAndApprovalsPanel.tsx`, `tests/unit/m6-automation.test.ts`). Supports instant doctor-delay shifting + contact notifications, mandatory human approval for day cancellation with alternative date offers, one-tap approval queue on `/clinic/board`, 10-minute undo from `appointment_events`, and per-clinic toggleable automation rules.
>
> **M5 Update (2026-11-30):** Added Channel Adapter Layer, Telegram Booking Bot, Staff Inbox, and No-Login Patient Status Link (`drizzle/0005_m5_channels_and_bot.sql`, `src/modules/channels/{types,telegram}.ts`, `src/modules/bot/{intent,service,actions}.ts`, `/api/webhooks/telegram/[accountId]`, `/status/[token]`, `/clinic/inbox`, `StaffInboxWorkspace.tsx`, `tests/unit/m5-bot.test.ts`). Supports Egyptian Arabic, Franco-Arabic, and English intent extraction (Gemini 2.5 Flash + deterministic fallback), live slot booking via `SchedulingEngine`, FAQs from DB config, doctor delay/cancel commands, emergency/medical handoff to Staff Inbox, and built-in Bot Simulator.
>
> **M4 Update (2026-11-29):** Added Self-Serve Onboarding & 7-Day Free Trial (`drizzle/0004_m4_onboarding.sql`, `src/modules/onboarding/{schemas,extractor,repository,actions}.ts`, `src/components/onboarding/OnboardingWizard.tsx`, `src/components/clinic/TrialBanner.tsx`, `/onboarding`, `tests/unit/m4-onboarding.test.ts`). Supports switchable Guided Steps and Gemini 2.5 Flash Conversational Onboarding editing the same `onboarding_sessions.draft_profile`, 1-week schedule preview Review screen, Sandbox vs. Live launch (7-day trial + read-only expiry check), while keeping demo orgs intact.
>
> **M3 Update (2026-11-29):** Added unified Scheduling Engine, Secretary Booking UI, and Live Day Board (`drizzle/0003_m3_scheduling.sql`, `src/modules/scheduling/{types,phone,transitions,engine,repository,actions}.ts`, `src/components/clinic/LiveDayBoard.tsx`, `/clinic/board`, `tests/unit/m3-scheduling.test.ts`, `tests/integration/m3-concurrency.test.ts`). Supports `slots`, `queue`, `hybrid`, and `waves` modes, DST-safe `Africa/Cairo` time math, PostgreSQL `EXCLUDE USING gist` double-booking prevention, unique queue numbers, `contacts` (no patient file until visit completed), `appointment_events` history, `day_sessions` live delay tracking, and bilingual AR/EN live day board.
>
> **M2 Update (2026-11-29):** Added full specialty-agnostic Configuration Layer (`drizzle/0002_m2_configuration_layer.sql`, `src/data/drizzle-schema.ts`, `src/modules/config/{schemas,templates,repository,actions}.ts`, `/clinic/settings`, `ClinicSettingsWorkspace.tsx`, `scripts/seed-demo.mjs`, `tests/unit/m2-config.test.ts`). Supports `organizations` (with `solo|multi_branch|center`, `trial_ends_at`, `default_locale`, `timezone`), `specialties`, `specialty_templates`, `branches`, `providers`, `provider_branches`, `visit_types`, `working_hours`, `schedule_exceptions`, `booking_rules`, `automation_settings`, and `custom_fields` — all tenant-scoped with RLS. Seeded 6 specialty templates + 2 contrasting demo orgs (Dermatology multi-doctor center + OB/GYN multi-branch solo doctor).
>
> **M1 Update (2026-11-29):** Platform pivoted per `AGENT_BRIEF.md` (see `docs/AUDIT.md` and `docs/STACK.md`).
> - **Removed:** Patient portal (`/patient/*`, `components/patient/home/*`, patient auth/invites/role heuristic), payments & cash ledger (`CashLedgerSummary`, `PaymentStatus`, `checkInAndCollectPayment`), local file persistence (`.data/store.json`, `.data/ocr_sessions.json`), stray `live.js` script, `.tmp-projects.json`, and `bun.lock`.
> - **Added:** Drizzle ORM (`drizzle.config.ts`, `src/data/drizzle-schema.ts`, `drizzle/0001_m1_cleanup_and_rls.sql`), Cloudflare R2 storage client (`src/lib/storage.ts`), `withTenantContext` RLS helper (`src/data/db.ts`), `Africa/Cairo` timezone utilities (`src/lib/timezone.ts`), persisted AR/EN RTL/LTR cookie sync (`src/i18n/client.ts`), production `/dev/*` 404 guard (`src/app/dev/layout.tsx`), restored `scripts/{guards,migrate,db-reset,seed-demo}.mjs`, Vitest unit tests (`tests/unit/m1-foundation.test.ts`), and GitHub Actions CI (`.github/workflows/ci.yml`).
> - **Medical records (EHR workspace, timeline, tabs):** Preserved intact.

This document contains every detail of the project, organized so a chatbot with no project access can answer questions about any part of it. It is the single source of truth for the codebase at `E:/orca/workspaces/umbrella-system/gannet`.

---

## 1. PROJECT IDENTITY

| Field | Value |
|---|---|
| Project name | umbrella-system |
| Package name | `umbrella-system` |
| Version | 0.1.0 |
| Description | Dual-sided clinical electronic health record system centered on a tactile, paper-metaphor Patient Clinical Workspace |
| Type | Private Next.js 16 App Router application |
| Root dir | `E:/orca/workspaces/umbrella-system/gannet/` |
| Product docs | `docs/PACK.md` (rebuild pack), `docs/PRD.md`, `docs/project-brain.md` (both identical to PACK.md) |

### Purpose
Clinic staff cannot see one patient's whole clinical story in one place. Records live in scattered tabs and paper. The system gives clinicians a high-density, 8-tab stepladder navigation workspace with an interactive continuous care timeline, plus a separate patient-facing app for upcoming care, lab readings, and care plans.

### Users
- **Clinic staff**: physicians, specialists, nurses, receptionists → use `/clinic/*` (clinic app)
- **Patients**: use `/patient/*` (patient app)
- Two route groups, server-enforced role separation. No role switcher in UI.

### Brand personality
- Voice & Tone: Precise, clinical, tactile, restrained, authoritative
- Three-word personality: Tactile, Clinical, Grounded
- Emotional goal: Clinical confidence, calmness, immediate spatial orientation under high cognitive load

---

## 2. TECH STACK

| Layer | Technology | Version / notes |
|---|---|---|
| Framework | Next.js | 16.4.6, App Router |
| Language | TypeScript | 5.x, strict mode |
| Styling | Tailwind CSS | v4 via `@tailwindcss/postcss`, tokens as CSS variables |
| Fonts | Inter (Latin) + IBM Plex Sans Arabic (Arabic RTL) | via `next/font/google`, `display: swap` |
| Database | Neon Postgres | Auth, RLS, Storage |
| Auth | Neon Auth (`@neondatabase/auth/next`) | Managed Better Auth; accounts created via admin API only |
| Validation | Zod | 4.6.7 |
| Time math / timeline | D3 | `d3-scale`, `d3-zoom`, `d3-selection`, `d3-time`, `d3-quadtree` |
| Animations | Framer Motion | `motion` 14.1.0 |
| Icons | lucide-react | 1.56.0 |
| QR codes | qrcode | 1.5.4 |
| AI | `@google/genai` | 2.31.0 (Gemini), plus OpenRouter and Groq keys |
| Testing | Vitest | 5.0.4, jsdom, `tests/unit/**` |
| E2E / visual | Playwright | 1.64.0, `tests/visual/**`, 4 viewports |
| Lint | ESLint | 9, `eslint-config-next` |
| Forms | Server Actions + FormData | No client form library |
| State | React hooks only | No Redux/Zustand |

### `package.json` scripts
- `dev` — `node scripts/generate-tokens.mjs && next dev`
- `build` — `node scripts/generate-tokens.mjs && next build`
- `start` — `next start`
- `tokens:generate` — `node scripts/generate-tokens.mjs`
- `guards` — `node scripts/guards.mjs`
- `lint` — `node scripts/generate-tokens.mjs && node scripts/guards.mjs && eslint && tsc --noEmit`
- `test` — `node --max-old-space-size=4096 ./node_modules/vitest/vitest.mjs run`
- `test:watch` — `vitest`
- `test:e2e` — `playwright test`
- `db:migrate` — `node scripts/migrate.mjs`
- `db:reset` — `node scripts/db-reset.mjs`
- `seed:demo` — `node scripts/seed-demo.mjs`

### Key config files
- `next.config.ts` — `cacheComponents: true`, `partialPrefetching: true`, `experimental.agentUpgrade: 'security'`
- `tsconfig.json` — strict, `moduleResolution: bundler`, path alias `@/*` → `./src/*`
- `vitest.config.ts` — jsdom env, globals, setup `./tests/setup.ts`, include `tests/unit/**`, alias `@`
- `playwright.config.ts` — 4 projects: desktop-en (1470×1024), mobile-en (390×844), desktop-ar (1470×1024), mobile-ar (390×844); `baseURL: http://localhost:3000`; webServer `npm run start`
- `postcss.config.mjs` — `@tailwindcss/postcss`
- `eslint.config.mjs` — next vitals + next typescript, ignores `.next/`, `out/`, `build/`, `next-env.d.ts`
- `proxy.ts` — `auth.middleware({ loginUrl: '/login' })`, matcher: `/clinic/:path*`, `/patient/:path*`, `/auth/callback`

---

## 3. DIRECTORY STRUCTURE (every file)

### Root
```
package.json              — manifest, scripts, dependencies
package-lock.json / bun.lock — lockfiles
tsconfig.json             — TS config, path alias @/*
next.config.ts            — Next.js config
next-env.d.ts             — Next.js type references (auto-generated, gitignored)
vitest.config.ts          — Vitest config
playwright.config.ts      — Playwright E2E config
postcss.config.mjs        — Tailwind v4 PostCSS plugin
eslint.config.mjs         — ESLint flat config
.env.local                — DATABASE_URL, GEMINI_API_KEY, OPENROUTER_API_KEY, GROQ_API_KEY, NEON_AUTH_* (gitignored)
.gitignore                — node_modules, .next, .env*, *.tsbuildinfo, tests, AGENTS.md, CONTEXT.md, .data/
README.md                 — generic Next.js README (not project-specific)
DESIGN.md                 — design tokens + overview (markdown mirror of tokens.json)
PRODUCT.md                — product purpose, users, brand, accessibility
.tmp-projects.json        — binary-ish temp file (not UTF-8)
```

### `src/`
```
app/                      — Next.js App Router routes
components/               — React components (primitives, cards, patient, clinic, timeline, overlays, state, forms, sync, telehealth, communication, fhir, compliance, registration, ui)
lib/                      — auth (client, server, role), signedAccess, fhir, offlineSync, compliance
data/                     — schema.sql, schemas.ts (Zod), types.ts, db.ts, repository.ts, actions.ts, patientAIGenerator.ts, ocrService.ts, messagingAdapters.ts, labCatalog.ts, drugCatalog.ts
i18n/                     — en.ts, ar.ts (copy decks), index.ts
styles/                   — tokens.generated.css, tokens.generated.ts (auto-generated from docs/design/tokens.json)
scripts/                  — generate-tokens.mjs
public/                   — images (tiffany-woodward.png, mri-scan.jpg, imaging/)
.env.local                — secrets (gitignored)
```

### `src/app/` routes
```
layout.tsx                — Root layout: Inter + IBM Plex Sans Arabic fonts, metadata, live.js script
page.tsx                  — Root: redirects to /login
globals.css               — Tailwind import + tokens import, body colors, RTL font switch
api/auth/[...path]/route.ts — Neon Auth handler (GET, POST)
api/ocr-session/route.ts  — OCR session CRUD (reads/writes .data/ocr_sessions.json), 1-hour cleanup
api/media/imaging/route.ts — Signed media access (verifySignedMediaToken), serves private imaging files
auth/callback/page.tsx    — OAuth callback: exchanges session verifier, routes by role
(clinic)/clinic/page.tsx  — Provider Home: patients grid, schedule, stats, attention list, AddPatientSheet
(clinic)/clinic/schedule/page.tsx — Schedule workspace page
(clinic)/clinic/patients/[id]/page.tsx — Patient Workspace entry (staff side)
(clinic)/clinic/ocr-mobile/page.tsx — OCR mobile capture page
(patient)/patient/page.tsx — Patient Home: Next up, Health snapshot, Quick log, My care plan
(auth)/login/page.tsx     — Login: email/password + Google social
(auth)/login/actions.ts   — signInAction, signUpAction (server)
(auth)/signup/page.tsx    — Signup
(auth)/reset-password/page.tsx — Reset password (email only, mock sent state)
dev/data/page.tsx         — Dev data inspector: row counts, reseed, add vitals/visit, links to workspaces
dev/gallery/page.tsx      — Dev gallery: all 17 shared components with mock props, EN/AR toggle
```

### `src/components/` — every component

**primitives/** (shared, built once in S0)
- `AppFrame.tsx` — dark plum rounded outer frame, canvas inside. Props: children, className, margin. Banded depth: top/bottom bands `frame`, sides `frameSide`.
- `NotchHeader.tsx` — dark plum header band. Left: optional close button + title from copy deck. Right: controls. Props: title, onClose, closeAriaLabel, controls, className.
- `FilterRow.tsx` — round filter-sliders button + multi-select category pills. Selected=white, unselected=surface. Sliders resets. Props: items, selected, onToggle, onReset, resetLabel.
- `CircleButton.tsx` — white circle, line icon, 44px min touch target. Sizes sm/md/lg. Props: icon, label, size, active.
- `PillTabs.tsx` — fully rounded tab strip. Active=white pill, inactive=surface. Horizontal scroll on narrow (no arrows). Props: tabs, activeTab, onChange.

**cards/** (module cards, metrics, records, chips)
- `ModuleCard.tsx` — surfaceRaised card, title left, optional up-right arrow button, content, optional handle hump.
- `IdentityCard.tsx` — photo, sex/age, name, context rows (label+value+arrow), critical allergy chip.
- `MetricsStrip.tsx` — 5 columns: Diagnosis, Pulse, Pressure, Oxygen, Temperature. Label over value + unit. Caption "Recorded <date> by <name>".
- `RecordRow.tsx` — date (day+month) + rounded pill with white circle icon + record title. Visit rows use recordVisit tint.
- `RangeBar.tsx` — hatched neutral bar, 5 colored zones (low/borderline/normal/borderline/high), dark marker dot at true value.
- `MetricCard.tsx` — timeline L3: title, up-right button, day label, sparkline, value pill, average, delta pill.
- `MedicationChip.tsx` — dark-grey pill, white circle icon, name, ×N doses/day multiplier.
- `ImagingThumbCard.tsx` — rounded image, modality chip top-left, round arrow button bottom-right.
- `PatientFolderCard.tsx` — clinic folder: MRN tab, record chips, front card (avatar, name, sex·age, status), last visit, primary concern, kebab menu.

**patient/** (patient workspace tabs)
- `PaperPatientWorkspace.tsx` — 105KB main workspace shell. 8 stepladder tabs (Overview, AI Analysis, Visits, Medications, Labs, Imaging, Allergies, Genetics). Identity card, vitals panel, timeline filter toolbar, InteractiveTimeline, 3 bottom cards (Vital Signs History, Records, Labs), 5 overlays (social history, care plan, vitals telemetry, record vital, complete records, labs), CommunicationModal, FHIRInteroperabilityModal, ComplianceCenterModal.
- `PatientContextBar.tsx` — avatar, name, sex·age, MRN, critical allergy chip. Shown on all tabs except Overview.
- `VisitsTabView.tsx` — visits grouped by month, Before/During/After segments, new visit sheet, telehealth button.
- `MedicationsTabView.tsx` — Current | History pills, MedicationChip, row actions (change dose, pause, stop), Show on timeline, allergy sensitivity banner, PrescriptionOCRModal.
- `LabsTabView.tsx` — grouped by date, RangeBar, trend overlay, unreviewed dot, mark reviewed, Egyptian lab catalog.
- `ImagingTabView.tsx` — imaging grid, viewer, upload.
- `AllergiesTabView.tsx` — substance, reaction, severity, status rows.
- `GeneticsTabView.tsx` — finding, source document, date rows.
- `AIAnalyticsTabView.tsx` — AI ensemble: question pills, statements with source chips, "AI-generated · <time>" label, Regenerate, Save to note.
- `PrescriptionOCRModal.tsx` — OCR prescription capture/verification.
- `home/QuickLogCard.tsx`, `home/NextUpCard.tsx`, `home/HealthSnapshotCard.tsx`, `home/MyCarePlanCard.tsx` — Patient Home cards.

**clinic/** (clinic workspace)
- `PatientsWorkspace.tsx` — patient folders grid, search, filters, load more.
- `ScheduleWorkspace.tsx` — today's schedule appointments.
- `ClinicNotchNavbar.tsx` — clinic header: Patients tab, search, Add patient, bell, doctor menu.
- `SmartIntakeWorkspace.tsx` — smart intake workflow.

**timeline/** (clinical timeline)
- `InteractiveTimeline.tsx` — 59KB: D3 time math, two lenses (L2 zoomed-out, L3 zoomed-in), pan/zoom, scrubber sync, filters, overlays, keyboard.
- `TimelineNode.tsx` — milestone, child, dot, endNode, cluster variants.
- `Scrubber.tsx` — density dot matrix, year labels, visible window pill, two-way sync.

**overlays/** — `OverlaySheet.tsx`, `Portal.tsx`, `AnchoredPopover.tsx`

**state/** — `PermissionDeniedState.tsx`, `LoadingSkeleton.tsx`, `ErrorState.tsx`, `EmptyState.tsx`

**forms/** — `AddPatientSheet.tsx`

**sync/** — `SyncStatusBadge.tsx`, `SyncCenterModal.tsx`

**telehealth/** — `TelehealthRoomModal.tsx`

**communication/** — `CommunicationModal.tsx`

**fhir/** — `FHIRInteroperabilityModal.tsx`

**compliance/** — `ComplianceCenterModal.tsx`

**registration/** — `VerticalDayTimeline.tsx`, `VisitCyclesModal.tsx`, `SmartBookingModal.tsx`, `AIReceptionistDrawer.tsx`

**ui/** — `Folder.jsx` (69KB, WebGL folder visualization, evidence only / legacy), `Folder.css`, `Folder.d.ts`

### `src/lib/`
```
auth/client.ts    — createAuthClient() from @neondatabase/auth/next
auth/server.ts    — createNeonAuth with NEON_AUTH_BASE_URL + cookie secret
auth/role.ts      — resolveRole(email): patient if email contains "patient", else staff; homePathForRole/homePathForEmail
signedAccess.ts   — generateSignedMediaUrl / verifySignedMediaToken (HMAC-SHA256, 5 min default expiry)
fhir.ts           — FHIR R4 converters (Patient, Observation, Lab, MedicationRequest, Encounter, AllergyIntolerance), bundle export/import
offlineSync.ts    — SyncState machine: local_draft → queued → syncing → synced/failed/conflict; OfflineSyncEngine singleton
compliance.ts     — Egypt PDPL 151/2020: production compliance gate, patient consent lifecycle, SHA-256 tamper-evident audit trail, DSAR report, data masking (National ID, phone, name redaction)
```

### `src/data/`
```
schema.sql          — 18 tables: organizations, memberships, invites, patients, visits, appointments, medications, medication_events, vital_observations, symptoms, lab_results, imaging_studies, ecg_waveforms, allergies, genetic_findings, hospitalizations, procedures, documents, care_events. All have org_id + RLS. Soft delete (deleted_at) on clinical rows. Provenance fields on every clinically meaningful row.
schemas.ts          — Zod schemas: CreatePatientSchema, AddObservationSchema
types.ts            — TypeScript interfaces: Patient, CareEvent, Milestone, TimelineEvent, TimelineData, SeriesPoint, VitalObservation, Appointment, Visit, ClinicStats, Allergy, LabResult, Medication, MedicationEvent, ImagingStudy, GeneticFinding, ChatMessage, etc.
db.ts               — getDb() (Neon serverless), readStore/writeStore (local .data/store.json fallback)
repository.ts       — 2,300+ line data layer: getPatients, getPatientById, getTimeline, getSeries, createPatient, deletePatient, getPatientCareEvents, getPatientVitals, createVital, getClinicAppointments, getClinicStats, sendPatientInvite, getPatientAllergies, getPatientLabs, createCareEvent, getPatientMedications, getPatientMedicationEvents, createMedication, updateMedicationStatus, updateMedicationDose, updateMedication, getPatientVisits, getVisitById, getVisitVitals, createVisit, updateVisitStage, updateVisitNotes, getLabTrends, markLabReviewed, createLabResult, getPatientImaging, getImagingStudyById, createImagingStudy, createAllergy, updateAllergy, deleteAllergy, getPatientGenetics, createGeneticFinding, recordPatientObservation, recordPatientMedicationTaken, getPatientHomeData, confirmAndPrescribeOCRItem, chat messages, etc.
actions.ts          — Server Actions wrapping repository: createPatientAction, deletePatientAction, fetchPatientsAction, fetchClinicStatsAction, fetchClinicAppointmentsAction, fetchPatientEventsAction, createVitalAction, fetchPatientAllergiesAction, fetchPatientLabsAction, fetchDevSummaryAction, add30DaysVitalsAction, addRandomVisitAction, createCareEventAction, fetchPatientMedicationsAction, createMedicationAction, updateMedicationStatusAction, updateMedicationDoseAction, updateMedicationAction, fetchPatientVisitsAction, fetchVisitByIdAction, createVisitAction, updateVisitStageAction, updateVisitNotesAction, fetchLabTrendsAction, markLabReviewedAction, createLabResultAction, fetchPatientImagingAction, fetchImagingStudyByIdAction, createImagingStudyAction, getSignedStudyUrlAction, createAllergyAction, updateAllergyAction, deleteAllergyAction, fetchPatientGeneticsAction, createGeneticFindingAction, fetchPatientHomeDataAction, recordPatientObservationAction, recordPatientMedicationTakenAction, processPrescriptionOCRAction, confirmAndPrescribeOCRItemAction, fetchPatientMessagesAction, sendChatMessageAction, dispatchExternalNotificationAction, exportPatientFHIRBundleAction, importPatientFHIRBundleAction, checkComplianceGateAction, getPatientConsentsAction, updatePatientConsentAction, getAuditLogsAction, verifyAuditTrailIntegrityAction, generateDSARAction, generatePatientAIAnalyticsAction, registration hub actions (fetchRegistrationHubAction, previewPatientCycleStepAction, bookSmartTimelineSlotAction, resizeDayBlockAction, moveDayBlockAction, adjustDayBlockStartAction, borrowFromPreviousHourAction, checkInAndCollectPaymentAction, startConsultationFromTimelineAction, completeConsultationAndAdvanceQueueAction, overrideQueueWithAuditAction, upsertVisitCycleTrackAction, executeTimelineAICommandAction, fetchPatientQueueTrackerAction, fetchPatientFamilyMembersAction, sendReceptionistBotTurnAction)
patientAIGenerator.ts — generatePatientAICards: AI ensemble synthesis across patient history, meds, labs, visits, care events, allergies, genetics, imaging, vitals
ocrService.ts       — OCR service
messagingAdapters.ts — sendWhatsAppMessage, sendTelegramMessage, renderTemplate
labCatalog.ts       — EGYPTIAN_LAB_CATALOG, LAB_CATEGORIES, findLabCatalogItem
drugCatalog.ts      — drug catalog (Egyptian medication names)
```

### `src/i18n/`
```
index.ts    — Locale type ('en' | 'ar'), dictionaries, getDictionary, isRtl
en.ts       — English copy deck: common, doctorMenu, schedule, attention, auth, roles, screens, filters, metrics, folder, patientHome, medications, visits, labs, imaging, allergies, genetics, states, ocr, aiAnalytics, communication, telehealth, sync, compliance, registration, platform (~583 lines)
ar.ts       — Arabic copy deck (RTL), same structure as en
```

### `src/styles/`
```
tokens.generated.css   — CSS variables from tokens.json (--color-*, --radius-*, --stroke-*, --shadow-*, --motion-*, --timeline-*, @theme Tailwind extensions)
tokens.generated.ts    — TypeScript tokens object + type exports (ColorToken, RadiusToken, SpaceToken, StrokeToken)
```

### `scripts/`
```
generate-tokens.mjs   — reads docs/design/tokens.json, writes src/styles/tokens.generated.css + .ts
```

### `public/`
```
tiffany-woodward.png       — portrait image (demo patient Tiffany Woodward)
tiffany-woodward-portrait.jpg — portrait variant
mri-scan.jpg               — MRI scan demo image
imaging/renal-us-hero.png  — renal ultrasound imaging thumb
imaging/echo-hero-1.png    — echocardiogram imaging thumb
```

### `docs/` (specification and evidence)
```
PACK.md         — rebuild pack v5: everything (workflow, decisions, references, design system, page specs, timeline, demo data, authz, slices, kickoff prompts)
PRD.md          — product requirements (identical to PACK.md core)
project-brain.md — identical to PACK.md
design/
  tokens.md        — design tokens (measured from ref images, frozen)
  tokens.json      — committed source of truth for token values (only place a token value lives)
  components.md    — 17 shared components spec
  pages.md         — page-by-page design spec with closed inventories
  timeline.md      — clinical timeline engine spec
  demo-data.md     — demo data spec
  permissions.md   — permission matrix + RLS rules
  code-style.md    — code style conventions
evidence/
  s0-foundation/ … s13-patient-home/   — Playwright screenshot evidence per slice
  l1-prescription-ocr/ … l8-security-compliance-qa/ — later phase evidence
adr/
  0001-one-backend.md
  0002-roles-and-routing.md
  0003-reference-authority.md
  0004-timeline-engine.md
  0005-demo-data-and-dev-tools.md
  0006-copy-deck-languages-units.md
  0007-folder-colors.md
  0008-overview-top-right-slot.md
  0009-frame-margin.md
  0010-provider-home-chrome.md
  0011-open-decisions-resolved.md
  0012-s0-design-decisions.md
agents/
  triage-labels.md, issue-tracker.md, domain.md
reference/
  ref-1-plum-shell.png     — authentic main reference (theme, workspace shell, zoomed-in timeline lens)
  ref-2-drplus-overview.png — authentic overview (Overview layout, zoomed-out lens, scrubber, bottom cards)
  ref-3-provider-home.jpg  — Gemini render, layout-only for Provider Home
  ref-4-patient-home.jpg   — Gemini render, layout-only for Patient Home
  ref-5-folder-style.png   — tiny, shape-only for patient folder
  ref-X-gemini-overview.jpg — retired Gemini patient overview (do not use)
```

### `.impeccable/live/`
```
config.json — impeccable live config
```

### `.data/` (local dev store, gitignored)
```
store.json — local JSON store fallback (patients, careEvents, vitals, appointments, visits, medications, labs, imaging, clinics, visitCycleTracks, patientCycleStates, clinicDayBlocks, queueOverrideAudits, patientDependentLinks)
```

---

## 4. DATA MODEL (schema.sql — 18 tables)

Every table has `org_id` and RLS. Every clinically meaningful row has provenance fields (`source`, `created_by`, `created_at`, `updated_by`, `updated_at`, `verified_by`, `verified_at`, `ai_generated`) and soft delete (`deleted_at`).

| Table | Key columns |
|---|---|
| `organizations` | id (PK), name, created_at |
| `memberships` | id (PK), user_id, org_id (FK), role (owner\|doctor\|nurse\|receptionist\|patient), unique(user_id, org_id) |
| `invites` | id (PK), org_id, email, role, token (unique), created_at, expires_at, accepted_at |
| `patients` | id (PK), org_id, mrn (unique), name, sex (Male\|Female\|Other), age, date_of_birth, phone, status (Stable\|New\|Follow-up\|Needs review\|Critical), user_id (nullable link to patient account), guardian_id, relationship, photo_path, primary_concern, social_history, care_plan, last_visit_date, created_at, updated_at, deleted_at |
| `visits` | id (PK), org_id, patient_id, title, visit_type, reason, notes, status (scheduled\|in-progress\|completed\|cancelled), stage (before\|during\|after), occurred_at, source, created_by, created_at, updated_by, updated_at, verified_by, verified_at, ai_generated, deleted_at |
| `appointments` | id (PK), org_id, patient_id, patient_name, scheduled_time, visit_type, status, actual_start, actual_end, created_at |
| `medications` | id (PK), org_id, patient_id, name, strength, doses_per_day, route, instructions, status (active\|paused\|stopped\|completed), start_date, end_date, source, created_by, created_at, verified_by, verified_at, deleted_at |
| `medication_events` | id (PK), org_id, patient_id, medication_id, event_type (start\|change\|pause\|stop), detail, occurred_at, source, created_by, created_at, deleted_at |
| `vital_observations` | id (PK), org_id, patient_id, visit_id, metric (pulse\|pressure\|oxygen\|temp\|glucose\|weight\|mood), value, unit, measured_at, source, created_by, created_at, verified_by, verified_at, ai_generated, deleted_at |
| `symptoms` | id (PK), org_id, patient_id, visit_id, symptom, severity (mild\|moderate\|severe), occurred_at, source, created_by, created_at, deleted_at |
| `lab_results` | id (PK), org_id, patient_id, visit_id, test_name, value, unit, reference_low, reference_high, status (normal\|borderline\|abnormal\|critical), occurred_at, reviewed_by, reviewed_at, source, created_by, created_at, deleted_at |
| `imaging_studies` | id (PK), org_id, patient_id, visit_id, modality, title, report_text, image_path, occurred_at, source, created_by, created_at, deleted_at |
| `ecg_waveforms` | id (PK), org_id, patient_id, visit_id, title, samples (JSONB), occurred_at, source, created_by, created_at, deleted_at |
| `allergies` | id (PK), org_id, patient_id, substance, reaction, severity (mild\|moderate\|severe\|critical), status, source, created_by, created_at, deleted_at |
| `genetic_findings` | id (PK), org_id, patient_id, finding, source_document, occurred_at, source, created_by, created_at, deleted_at |
| `hospitalizations` | id (PK), org_id, patient_id, reason, facility, admitted_at, discharged_at, source, created_by, created_at, deleted_at |
| `procedures` | id (PK), org_id, patient_id, visit_id, name, notes, occurred_at, source, created_by, created_at, deleted_at |
| `documents` | id (PK), org_id, patient_id, visit_id, title, document_type, file_path, ... |
| `care_events` | id (PK), org_id, patient_id, kind, occurred_at, ended_at, visit_id, source_table, source_id, label, summary, provenance fields — unified timeline index, maintained by triggers/server in same transaction as source row |

### `care_events` kinds (6 filter pills)
Office visits, Medications, Labs, Procedures, Hospitalizations, Imaging

### `RecordKind` type (TypeScript)
`'visit' \| 'medication' \| 'lab' \| 'imaging' \| 'procedure' \| 'hospitalization' \| 'vitals' \| 'symptom'`

### `ProvenanceSource` type
`'staff' \| 'doctor' \| 'patient' \| 'ocr' \| 'import' \| 'system'`

---

## 5. AUTHORIZATION & SECURITY

### Model (ADR-0002, PACK.md §9.3)
- Identity → membership → role resolved on server for every request
- Two route groups with server guards: `/clinic/*` (staff), `/patient/*` (patients)
- Staff session can never render `/patient/*`; patient session can never render `/clinic/*`
- No role switcher, toggle, tab, query param, or dev bar that changes privileges (hard rule 5)
- `resolveRole(email)` in `src/lib/auth/role.ts`: email contains "patient" → patient, else staff (temporary heuristic until DB role column lands)

### Write policy (no shared clinical form)
| Path | Who | Provenance | Can write |
|---|---|---|---|
| Staff entry | Doctor, Nurse | `staff` \| `doctor` | Provider-authored records |
| Patient entry | Patient | `patient` | Patient-generated observations only (home BP, glucose, weight, heart rate, symptoms, mood). Never verified. Cannot set provider-only fields (verification, diagnosis, orders, interpretation) |

### Permission matrix (docs/design/permissions.md)
| Capability | Owner/Admin | Doctor | Nurse | Receptionist | Patient |
|---|---|---|---|---|---|
| Clinic administration | ✓ | ✗ | ✗ | ✗ | ✗ |
| All clinical records read | ✓ | ✓ | ✓ | ✗ | Own only |
| All clinical records write | ✗ | ✓ | Limited | ✗ | Patient observations only |
| Clinical verification | ✗ | ✓ | ✗ | ✗ | ✗ |
| Prescribe & titrate | ✗ | ✓ | ✗ | ✗ | ✗ |
| Write vital signs | ✗ | ✓ | ✓ (clinic) | ✗ | ✓ (home only) |
| Write symptoms | ✗ | ✓ | ✓ | ✗ | ✓ (patient-reported) |
| Write administrative data | ✓ | ✓ | ✗ | ✓ | ✗ |
| Schedule appointments | ✓ | ✓ | ✓ | ✓ | ✗ |

### RLS rules
- Multi-tenant: `org_id = current_setting('app.current_org_id', true)::text`
- Role isolation: staff queries their org only; patients query their own row + linked clinical rows
- Database CHECK constraints reject patient session writing non-patient source or verification fields

### Compliance (Phase L8, compliance.ts)
- Egypt PDPL Law 151/2020 compliance gate
- Patient consent lifecycle (treatment, telehealth, external_messaging, interoperability, ai_assistance), Art. 12 revocation
- SHA-256 tamper-evident audit trail (hash-chained)
- Data Subject Access Report (DSAR)
- Data masking: Egyptian National ID (14 digits → first 3 + last 3), phone masking, name redaction

---

## 6. DESIGN SYSTEM

### Token source of truth
`docs/design/tokens.json` is the ONLY committed source of token values. `scripts/generate-tokens.mjs` reads it and writes `src/styles/tokens.generated.css` and `src/styles/tokens.generated.ts`. Generated artifacts are gitignored.

### Colors (from tokens.json / tokens.generated.css)
**Base:**
- `frame` #D2DBD9 — dark plum outer frame/header band
- `frameSide` #C8D3D1 — lighter plum side borders
- `canvas` #E3E9E7 — workspace background (warm greige)
- `surface` #EEF2F1 — card interiors, inactive pills
- `surfaceRaised` #F6F8F7 — bottom cards, timeline cards
- `surfaceSubtle` #F2F5F4
- `surfaceMuted` #F8FAFA
- `white` #FCFEFD — active pills, circle buttons, scrubber track

**Ink:**
- `textPrimary`/`ink` #182426 — text, axis line, dark nodes
- `inkSecondary` #38484A
- `inkMuted` #546466 — secondary text
- `inkSoft` #738284 — dots, hairlines

**Primary brand:**
- `primary` #0F6B6E, `primaryHover` #0B5658, `primarySoft` #DCEEEF, `primaryBorder` #9CC7C9, `onPrimary` #FCFEFD

**Accent:**
- `accent` #CFE8E5 — the ONE accent (milestone nodes, active emphasis, count badges)
- `accentNeon` #E6FF33 — active timeline milestone nodes, selection highlights
- `accentLemon` #E6FF33

**Status (ONLY in range bars, status labels, critical alerts):**
- `statusCritical` #C43838, `statusWarning` #9F5808, `statusSuccess` #177A56, `statusInfo` #1C649C (+ soft/border/ink variants)

**Record category tints:**
- `recordVisit` #D96B6B, `recordMedication` #0F6B6E, `recordLab` #2B6CB0, `recordImaging` #6B4E9B, `recordAllergy` #C4511F, `recordGenetics` #2E7D67 (+ soft variants)

**Other:**
- `timelineInk` #182426, `scrubberWindow` #0F6B6E
- `tabSlate1`–`tabSlate4` #3E5052–#5D7375
- `borderHairline` #C2CDCB, `borderGrid` #DCE3E1, `axisLine` #5E6D6F

### Radii
`sm` 8px, `md` 12px, `lg` 16px, `card` 24px, `tile` 32px, `frame` 42px, `pill` 999px

### Spacing
`xs` 4px, `sm` 8px, `md` 12px, `lg` 16px, `xl` 24px, `2xl` 32px, `3xl` 48px

### Strokes
`axis` 1.5px, `branch` 1px, `hairline` 1px, `icon` 1.5px, `frameBand` 24px

### Shadows
`raised`, `lift`, `control`, `overlay`

### Motion
`duration`: fast 150ms, slow 250ms. `easing`: standard, exit. `prefers-reduced-motion` respected.

### Timeline tokens
`milestoneDiameterL1` 28px, `L2` 44px, `L3` 36px. `moduleWidth` 268px. `dotMin` 5px, `dotMax` 11px. `scrubberHeight` 44px. `maxNodes` 400.

### Fonts
- `grotesk`: Inter, system-ui, sans-serif
- `arabic`: IBM Plex Sans Arabic, system-ui, sans-serif
- Sizes: label 12px, body 14px, subhead 15px, cardTitle 20px, keyValue 28px, keyValueLarge 36px, brand 30px
- Weights: regular 400, medium 500, semibold 600, bold 700
- Line heights: tight 1.15, label 1.4, body 1.5, heading 1.25

### Hard rules (PACK.md §9.4, 12 rules)
1. No clinical content, names, IDs or numbers in components — everything from database
2. No copying content from reference images (including "Cardiology"); typos never copied
3. Authentic references win over Gemini; colors only from tokens; no raw color literals outside token file; yellow backdrop never used as background
4. Notch title shows screen title from copy deck; never specialty/department
5. No role/dashboard/workspace switcher in UI
6. All UI text from copy deck (EN/AR); no spec/dev vocabulary in UI
7. Every page has closed inventory; nothing outside it exists
8. All clinical writes through server under RLS
9. Every value shows unit; deltas carry unit; degree sign only for temperature; "change since" = association not causal
10. No work from later slice; one issue at a time; vertical slices only
11. Every slice renders seeded data + screenshot evidence; passing build necessary but not sufficient
12. AI never decides — suggestion only until clinician confirms

---

## 7. ROUTES & APP MAP (PACK.md §5)

```
/login                    — Login (staff/patient, no role picker)
/signup                   — Signup
/invite/[token]           — Invite (clinic name + role, read-only)
/reset-password           — Reset password
/clinic                   — Provider Home (staff only): patient folders, schedule, stats
/clinic/schedule          — Today's schedule (clinic-level page)
/clinic/patients/[id]     — Patient Workspace (staff only): 8 tabs
  /overview               — Overview: IdentityCard, MetricsStrip, timeline, bottom cards
  /ai-analytics           — AI Analytics (later slice: "Not available yet")
  /visits                 — Visits
  /visits/[visitId]       — Visit page (Before/During/After)
  /medications            — Medications
  /labs                   — Labs
  /imaging                — Imaging
  /allergies              — Allergies
  /genetics               — Genetics
/clinic/members           — Admin only (later slice)
/clinic/audit             — Admin only (later slice)
/patient                  — Patient Home (patient only): Next up, Health snapshot, Quick log, My care plan
/dev/gallery              — Dev only (404 in prod): all components with mock props
/dev/data                 — Dev only (404 in prod, owner account): row counts, reseed, links to workspaces
```

---

## 8. PAGES & COMPONENTS DETAIL

### Auth pages (§6.1)
Inside AppFrame. NotchHeader title ("Sign in"/"Create account"/"Reset password"), no close button. Right: language switch pill (EN\|AR). Centered ModuleCard (max-width ~420px) with wordmark, pill-shaped inputs on `surface`, one primary button (accent fill, ink text), secondary text links. Invite page shows clinic name + role (read-only). No role selector.
INVENTORY: wordmark, title, fields, primary button, secondary links, language switch, inline error text.

### Provider Home /clinic (§6.2)
Header: "Patients" tab, search pill (name/MRN/phone/DOB), Add patient button, bell CircleButton, doctor avatar+name+dropdown (Communication, Members, Audit, Language, Sign out).
Left column (~22%): Today's schedule — ModuleCard with count badge, appointment rows (time, patient name, visit type, 2 CircleButtons).
Center (~54%): Patients — ModuleCard, 4 filter pills (Recent/Today/Needs attention/Critical), folder grid (3 cols desktop), load more.
Right column (~24%): Needs attention card + Today stats card (4 tiles: Total patients, Completed today, Wait times, New admits).
Folder anatomy: MRN tab, up to 4 record-kind chips + date (+N), front card (avatar, name, Sex·Age, status label), hairline, Last visit + Primary concern rows, kebab (Open workspace, Send invite).
Status: Stable/New (neutral surface), Follow-up (accent fill), Needs review (outlined), Critical (ink fill, white text).
INVENTORY: notch tab, search pill, Add patient button, bell, doctor menu, icon rail (2 icons: Patients, Schedule), schedule card+rows, patients card, 4 filter pills, folders, load more, attention card+rows, stats card with 4 tiles.

### Patient Workspace shell (§6.3)
Modal-like page; close button returns to Provider Home. NotchHeader: close button + title "Patient workspace". Right: 8 PillTabs in order: Overview, AI Analytics, Visits, Medications, Labs, Imaging, Allergies, Genetics. Active = white pill. Horizontal scroll on narrow (no arrows). Overview shows IdentityCard; all other tabs show PatientContextBar (avatar, name, Sex·Age, MRN, critical allergy chip). Unbuilt tabs show "Not available yet".

### Overview (§6.4)
IdentityCard (~22% wide): photo, Sex·Age, name, Social history + Care plan rows (arrow→overlay), critical allergy chip. MetricsStrip (5 columns: Diagnosis, Pulse, Pressure, Oxygen, Temperature + "Recorded <date> by <name>" caption). FilterRow: sliders button + 6 pills (Office visits, Medications, Labs, Procedures, Hospitalizations, Imaging). Timeline region. Zoom +/- buttons. Scrubber. 3 bottom cards: Vital Signs History, Records, Labs.
INVENTORY: notch (close, title, 8 tabs), IdentityCard, MetricsStrip+caption, filter button+6 pills, timeline region, zoom buttons, scrubber, 3 bottom cards, "+" end node.

### Patient Home (§6.7)
NotchHeader: "My care", bell, avatar+name dropdown (Language, Sign out). 2×2 cards: Next up (next due medication + Log taken), Health snapshot (BP + glucose with target ranges), Quick log (symptoms/vitals buttons + note field), My care plan (checklist, next appointment, goal).

---

## 9. TIMELINE ENGINE (PACK.md §7, docs/design/timeline.md, ADR-0004)

### Architecture
- Projection over unified `care_events` index. DB tables are source of truth.
- D3 owns time math only (`d3-scale`, `d3-zoom`, `d3-selection`, `d3-time`, `d3-quadtree`). D3 never mutates React-owned DOM.
- React renders SVG/DOM from pure layout functions.
- Per-frame gesture motion: imperative `transform` writes (translate only, never scale).
- Structure (clusters, lanes, connectors) recomputed when gesture ends or level changes.
- ONE component renders two lenses by zoom level.

### Data contract
`getTimeline(patientId, from, to, kinds[])` → `{ milestones: [{id, at, title}], events: [{id, kind, at, endAt?, visitId?, label, value?, unit?, status?, flags?}] }`
`getSeries(patientId, metric, from, to)` → `SeriesPoint[]` [{at, value, systolic?, diastolic?}]

### Parent assignment
`visitId` if present; else nearest previous milestone within 14 days; else orphan (dot on axis or child hanging from axis).

### Zoom levels
| Level | px/day | What is drawn |
|---|---|---|
| L1 years | < 1.5 | small milestone nodes, grey density dots with counts, year/quarter labels. No branches. |
| L2 months (DEFAULT, ref-2 lens) | 1.5–9 | milestones; per milestone white circle child nodes (one per kind, kind icon, accent count badge if >1), staggered connectors; imaging events show ImagingThumbCard; month names at bottom. |
| L3 weeks (ref-1 lens) | 9–30 | each milestone expands: MedicationChips (left), MetricCards (BP first, then most-recently-outside-target), SymptomsCard, WaveformCard (ECG only), lab RangeBar card. Date label + interval label ("2 weeks since previous visit"). |
| L4 days | ≥ 30 | every individual event gets own node/card; metric cards show per-reading points. |

### MetricCard semantics (L3)
Covers period since previous milestone. Sparkline = readings in period. Dark value pill = last reading. "Average" = mean over period. Delta pill = signed value with unit vs previous period average (e.g. "+10 mmHg"). Red dot = away from target; accent-filled pill = toward it; neutral otherwise. Tooltip: "change since previous visit" = association, never causal. Degree sign only for temperature.

### Scrubber (§7.5)
White pill track below timeline spanning full history (first event to 1 month after today). Density dot matrix (1 column per week, up to 4 stacked dots by count, inkSoft). Year labels along bottom edge. Dark ink pill overlays visible window with white dots + rounded end caps. Drag window to pan, drag end caps to zoom. Two-way sync with timeline. + and − buttons left of track. Density respects active filter. Height ~44px.

### Build steps (gated, T1–T6, slices S4–S6)
T1: Axis, month hairlines/labels, milestones, dots, L2 only, no zoom. T2: L2 children (icon nodes, count badges, rounded-elbow connectors, imaging thumbnail, end "+" node). T3: Pan, zoom, level switching, zoom buttons, double-click zoom. T4: Scrubber two-way sync. T5: L3 lens (MedicationChips, MetricCards with average/delta, SymptomsCard, WaveformCard, lab card, interval labels, lane pager). T6: Filters, detail overlays, keyboard, add/edit from timeline, performance patient.

### Performance
Render only marks in viewport + one screen each side; cluster before render; DOM < 400 timeline nodes; 60 fps pan on 5,000-event performance patient.

### Timeline acceptance
- Seeded hero patient: default view ≥20 events across ≥4 month columns; L3 ≥2 milestones expand with chips and metric cards
- Add/edit/delete from UI changes timeline immediately (no reload); soft delete with undo removes it
- "+" end node never overlaps a node; connectors never cross modules; no module wider than token; no dead area below region
- Deltas always carry unit; keyboard-only user can reach and open any event

---

## 10. DEMO DATA SYSTEM (PACK.md §8, docs/design/demo-data.md, ADR-0005)

### Commands
- `npm run db:reset` — reset local DB, apply migrations
- `npm run seed:demo` — idempotent, deterministic (seeded PRNG, fixed timestamps relative to fixed anchor, no `now()`). Runs only when NODE_ENV ≠ production. Accounts via Neon Auth admin API (never hand-insert auth schema). Service-role key read only by seed script.
- `/dev/data` — dev only, 404 in prod, owner account: row counts per table/patient, "Reseed demo data", "Add 30 days of vitals", "Add a random visit", links to workspaces. Uses same server actions as product.
- Dev sign-in buttons: one per seeded account, REAL sign-in, never switch session role.

### Accounts (Org A "Nile Care Clinic")
`owner@`, `doctor@`, `nurse@`, `reception@`, `patient@` (linked to hero patient). Org B "Delta Family Clinic": `owner.b@` + one doctor. One unaffiliated account. All reserved test domain. Dev password from env var, never committed.

### 8 patients (Org A, all synthetic)
| # | Name | Age | Sex | Status | Story |
|---|---|---|---|---|---|
| 1 | Mostafa Ibrahim | 54 | M | Follow-up | HERO. Hypertension + T2D. 18-month history. Linked to patient@ |
| 2 | Fatma Hassan | 67 | F | Needs review | Hypertension + CKD stage 3. ~12 visits/2yrs. eGFR+creatinine trending. Unreviewed abnormal lab |
| 3 | Omar Hany | 66 | M | Critical | Heart failure. Unreviewed CRITICAL lab (potassium 6.3) today |
| 4 | Ahmed Nabil | 41 | M | Stable | Asthma. 4 visits, inhaler, mild symptom log |
| 5 | Salma Reda | 29 | F | Stable | Hypothyroidism on levothyroxine. TSH q3mo |
| 6 | Kareem Tarek | 31 | M | Stable | 3 routine visits, normal |
| 7 | Nour El-Sayed | 24 | F | New | Demographics only, zero events (exercises empty states) |
| 8 | Layla Mahmoud | 58 | F | — | PERFORMANCE patient (dev flag). 5 years, 5,000+ events |

### Hero patient 18-month story
Month 1 day 3: ED hypertensive urgency, 1-night hospitalization. Month 1 day 10: Visit 1 (HTN + T2D dx). Start amlodipine 5mg qd, metformin 500mg bid. Labs: HbA1c 9.1%, fasting glucose 168, LDL 162, creatinine 0.9. ECG sinus rhythm. Symptom: headache. Allergy: penicillin (rash, moderate). Months 2-3: Visits 2-3. Month 3: BP 152/94, amlodipine 5→10mg, start atorvastatin 20mg. Symptoms: dizziness, ankle swelling. Month 4: Visit 4, echo ordered. Month 5: Echo done (mild LVH, EF 60%). Month 6: Visit 5, HbA1c 8.2%, BP 138/86. Month 7: Visit 6, BP 140/90, add perindopril 4mg. Labs: K 4.3, Cr 1.0. Month 8: Visit 7, dry cough → stop perindopril, start telmisartan 40mg. Months 9-10: Visits 8-9, BP 132/82→130/80. Month 10: HbA1c 7.4%, metformin 500→850mg bid. Months 11-14: monthly visits, BP 128-132/78-82, LDL 98, ECG sample 2. Month 15: HbA1c 6.9%. Months 16-17: stable. Month 18: latest visit, labs, follow-up in 5 weeks.

### Generator rules
Home BP 2-3/week (patient-reported) + clinic reading at every visit (staff). Systolic 168→128, diastolic 102→80 with ±6/±4 noise. Pulse 78±6. SpO₂ 97-99%. Temp 36.5-36.9°C. Weight 94→88 kg. Fasting glucose 168→112 mg/dL. Every record carries provenance. 3 prescription scans + 1 lab PDF as synthetic placeholders.

### Minimum smoke-test content (hero patient)
≥17 visits, ≥4 medications (start/change/stop), ≥150 vital readings, ≥12 lab results across ≥5 dates, ≥2 imaging studies with image files, ≥10 symptom entries, 1 hospitalization, 2 ECG waveform samples, 1 allergy, ≥3 documents, default timeline ≥20 events across ≥4 month columns. Provider Home shows 8 folders. New patient shows only empty states.

---

## 11. VERTICAL SLICES (PACK.md §11)

### Core (S0–S13 — must be fully usable before Later)
- **S0 Foundation**: Repo, lean AGENTS.md, CONTEXT.md, ADRs; tokens file; AppFrame, NotchHeader, all shared components (§4.5) in /dev/gallery; copy deck EN/AR + RTL; guards §9.5 in CI; auth (login, signup, invite, reset); membership + role resolution; two route groups with guards; seeded accounts via admin API.
- **S1 Domain core + RLS + complete demo dataset + /dev/data**: All tables §9.2 with RLS; permission matrix; full RLS test suite; full seed §8; care_events index; repository functions (getPatients, getPatient, getTimeline, getSeries, mutations with provenance).
- **S2 Provider Home**: §6.2 with real data. 8 folders, chips, statuses, last visit, search, 4 filters, schedule, attention list, stats, empty state, 1,000-patient pagination test.
- **S3 Patient Workspace shell + Overview (static regions)**: §6.3 + §6.4 without timeline. Notch with 8 tabs, IdentityCard, MetricsStrip, FilterRow, bottom cards, PatientContextBar, "Not available yet" placeholders.
- **S4 Timeline T1+T2**: Axis, milestones, dots, month labels, L2 children, connectors, imaging thumbnail, end node.
- **S5 Timeline T3+T4**: Pan, zoom, levels, buttons, scrubber two-way sync.
- **S6 Timeline T5+T6**: L3 lens (chips, metric cards, deltas, symptoms, waveform, lab card, interval labels, lane pager), filters, detail overlays, keyboard, performance patient.
- **S7 Add flows**: visit, vital reading, symptom, medication start (role-aware).
- **S8 Medications tab**: lifecycle (change, pause, stop), "Show on timeline".
- **S9 Visits tab + Visit page**: Before/During/After.
- **S10 Labs tab**: RangeBars, trend overlay, review.
- **S11 Imaging tab**: grid, viewer, upload, signed access.
- **S12 Allergies + Genetics tabs**.
- **S13 Patient Home**: §6.7, patient routes, patient observation path, care plan checklist.

### Later (L1–L8 — after Core approved)
- **L1 Prescription OCR + verification** (needs D8 drug catalog, D9 OCR provider/consent)
- **L2 AI Analytics** (§6.5)
- **L3 Communication** in-app, then WhatsApp and Telegram adapters
- **L4 Telehealth**
- **L5 Payments**
- **L6 Offline and sync** (local_draft → queued → syncing → synced/failed/conflict)
- **L7 FHIR mapping**
- **L8 Security and compliance hardening** (D10 legal gate before real data)

### Post-release only
Native mobile apps, predictive risk models, external lab/PACS/pharmacy integrations.

---

## 12. EXTERNAL INTEGRATIONS & LATER FEATURES

### OCR (L1)
- `api/ocr-session/route.ts` — OCR session CRUD, stores in `.data/ocr_sessions.json`, 1-hour TTL
- `PrescriptionOCRModal.tsx` — prescription capture/verification
- `processPrescriptionOCRAction`, `confirmAndPrescribeOCRItemAction` — server actions
- Open questions D8 (drug catalog source for Egyptian med names), D9 (OCR/vision provider + patient image consent)

### Communication (L3)
- `CommunicationModal.tsx` — conversation list + thread
- `messagingAdapters.ts` — sendWhatsAppMessage, sendTelegramMessage, renderTemplate
- `ChatMessage` type, `getPatientMessages`, `sendChatMessage`, `dispatchExternalNotification`
- Channels: in_app, whatsapp, telegram. Roles: doctor, patient, system. Status: queued, sent, delivered, read, failed.

### Telehealth (L4)
- `TelehealthRoomModal.tsx` — telehealth room
- WebRTC provider to buy (open decision D11)

### FHIR (L7)
- `fhir.ts` — FHIR R4 converters: toFHIRPatient, toFHIRObservation, toFHIRLabObservation, toFHIRMedicationRequest, toFHIREncounter, toFHIRAllergyIntolerance; exportPatientToFHIRBundle, importPatientFromFHIRBundle
- `FHIRInteroperabilityModal.tsx` — FHIR modal in workspace
- Server actions: exportPatientFHIRBundleAction, importPatientFHIRBundleAction

### Offline sync (L6)
- `offlineSync.ts` — SyncState machine: local_draft → queued → syncing → synced / failed / conflict. Entity types: care_event, vital, medication, visit, lab, patient. SyncQueueItem, SyncSummary types. `offlineSyncEngine` singleton.

### Compliance (L8)
- `compliance.ts` — production compliance gate (Egypt PDPL 151/2020), patient consent, audit trail (SHA-256 hash chain), DSAR report, data masking (National ID, phone, name)
- `ComplianceCenterModal.tsx` — compliance center UI
- Server actions: checkComplianceGateAction, getPatientConsentsAction, updatePatientConsentAction, getAuditLogsAction, verifyAuditTrailIntegrityAction, generateDSARAction

### AI Analytics (L2)
- `patientAIGenerator.ts` — generatePatientAICards: ensemble AI (Gemini, OpenRouter, Groq, heuristic). Produces synthesis caseSummary + regimenPills.
- `AIAnalyticsTabView.tsx` — question pills ("What changed?", "What matters?", "Since last visit"), statements with source chips, "AI-generated · <time>" label, Regenerate, Save to note (explicit confirm)
- Rule 12: AI never decides, suggestion only until clinician confirms
- Server action: generatePatientAIAnalyticsAction

### Registration service (Service 1)
- `src/modules/registration/` — types.ts, defaultClinicConfig.ts, repository.ts, scheduleEngine.ts
- ClinicConfig, VisitCycleStep, VisitCycleTrack, PatientCycleState, ResolvedCycleStep, ClinicDayBlock, DayBlockKind, QueueDoorStatus, PaymentStatus, RegistrationHubSnapshot, PatientQueueTrackerSnapshot
- Server actions: fetchRegistrationHubAction, previewPatientCycleStepAction, bookSmartTimelineSlotAction, resizeDayBlockAction, moveDayBlockAction, adjustDayBlockStartAction, borrowFromPreviousHourAction, checkInAndCollectPaymentAction, startConsultationFromTimelineAction, completeConsultationAndAdvanceQueueAction, overrideQueueWithAuditAction, upsertVisitCycleTrackAction, executeTimelineAICommandAction, fetchPatientQueueTrackerAction, fetchPatientFamilyMembersAction, sendReceptionistBotTurnAction
- Components: VerticalDayTimeline.tsx, VisitCyclesModal.tsx, SmartBookingModal.tsx, AIReceptionistDrawer.tsx

### Questionnaire
- `src/modules/questionnaire/` — engine.ts, types.ts

### EHR
- `src/modules/ehr/` — index.ts

---

## 13. TESTING & EVIDENCE

### Test strategy (PACK.md §10, PRD §Testing Decisions)
- Tests assert **external behaviour** — rendered output, HTTP status, database visibility as a role — never implementation details
- RLS negative tests (S1): for each role, route access and direct DB access, positive and negative; every forbidden write attempted directly against API and DB as wrong role is rejected; cross-org reads return nothing
- Timeline acceptance: ≥20 events across ≥4 month columns on hero patient default view; ≥2 milestones expanding at L3; add/edit/delete reflected without reload; deltas carry units; keyboard-only user can open any event
- Playwright evidence at 1470×1024 and 390×844 in EN/LTR and AR/RTL, beside matching reference crop, with deviation list → `docs/evidence/<slice>/`
- CI guards: no raw color literals outside token file; no user-facing string literals outside copy deck; source scan fails on reference sample content blocklist (reference patient names, "Cardiology", "180/120", "135/92"); no seed/fixture imports from application code; test fails if any file under `src/app` renders a control that changes session role
- Smoke test after seeding asserting minimum content in demo-data.md

### Test locations
- Unit: `tests/unit/**` (Vitest)
- Visual/E2E: `tests/visual/**` (Playwright)
- Evidence: `docs/evidence/<slice>/README.md` + screenshots

### Evidence folders
`s0-foundation`, `s1-domain-core`, `s2-provider-home`, `s3-patient-workspace`, `s4-s7-timeline`, `s8-medications`, `s9-visits`, `s10-labs`, `s11-imaging`, `s12-allergies-genetics`, `s13-patient-home`, `l1-prescription-ocr`, `l2-ai-analytics`, `l3-communication`, `l4-telehealth`, `l6-offline-sync`, `l7-fhir`, `l8-security-compliance-qa`

### Owner's 10-point check (after each UI issue)
1. App and reference side by side at same width
2. ONE thin horizontal axis with nodes on it
3. Connectors have rounded, axis-aligned elbows (not faint curves)
4. Modules are compact and fixed-width
5. Can add, edit, delete event and see it appear
6. Scrubber moves timeline and timeline moves scrubber
7. Every visible word is product language
8. All 8 tabs exist in order and are reachable
9. One accent color only, page background not bright yellow
10. No clinical content identical to reference images

---

## 14. ADR SUMMARY

| ADR | Title | Status | Decides |
|---|---|---|---|
| 0001 | One backend — Next.js + Neon | Accepted | §2.1, pack finding #5 |
| 0002 | Roles and routing — server-enforced, no switcher | Accepted | §2.1, §9.3, finding #8 |
| 0003 | Reference authority — authentic images govern | Accepted | §3, finding #1 |
| 0004 | Timeline engine — D3 math, React render, two lenses | Accepted | §2.1, §7 |
| 0005 | Demo data and dev tools | Accepted | §8, finding #2 |
| 0006 | Copy deck, languages and units | Accepted | §2.1, D1 |
| 0007 | Folder colors — neutral bodies, one accent | Accepted | D4 |
| 0008 | Overview top-right slot — vital-metrics strip | Accepted | D2 |
| 0009 | Frame margin — frame fills viewport | Accepted | D5 |
| 0010 | Provider Home chrome — icon rail and stats | Accepted | D6, D7 |
| 0011 | Open decisions resolved + accepted risks | Accepted | D1, D2, D4, D5, D12 |
| 0012 | S0 design decisions — node diameter, type stack, surface, frame border | Accepted | tokens.md open questions |

### Open decisions (not yet ADRs)
- D8: Drug catalog source for Egyptian medication names (needed at OCR slice)
- D9: OCR/vision provider and patient-image consent (needed at OCR slice)
- D10: Hosting region + legal review under Egypt PDPL 151/2020 (deferred to post-production)
- D11: Telehealth (WebRTC provider), Payments, WhatsApp Business (deferred)

---

## 15. KEY ENVIRONMENT VARIABLES

| Variable | Purpose | Source |
|---|---|---|
| DATABASE_URL | Neon Postgres connection string | .env.local |
| GEMINI_API_KEY | Google Gemini API key | .env.local |
| OPENROUTER_API_KEY | OpenRouter API key | .env.local |
| GROQ_API_KEY | Groq API key | .env.local |
| NEON_AUTH_BASE_URL | Neon Auth (Managed Better Auth) URL | .env.local |
| NEON_AUTH_COOKIE_SECRET | Cookie secret for auth | .env.local |
| SIGNED_MEDIA_SECRET | HMAC secret for signed media URLs | defaults to 'umbrella-clinical-imaging-secret-key-2026' |

---

## 16. HOW TO RUN

1. Install deps: `npm install` (or `bun install`)
2. Copy `.env.local` with real values (DATABASE_URL, NEON_AUTH_*, API keys)
3. Generate tokens: `npm run tokens:generate` (runs automatically on dev/build)
4. Dev server: `npm run dev` → http://localhost:3000
5. Reset DB: `npm run db:reset`
6. Seed demo: `npm run seed:demo`
7. Lint/typecheck: `npm run lint`
8. Unit tests: `npm run test`
9. E2E: `npm run test:e2e` (requires `npm run start` first)
10. Dev data inspector: http://localhost:3000/dev/data (dev only, owner account)
11. Dev gallery: http://localhost:3000/dev/gallery (all components with mock props)

---

## 17. DESIGN REFERENCES (images)

| File | Size | Governs |
|---|---|---|
| ref-1-plum-shell.png | 813×526 | THEME (colors, geometry), workspace shell, zoomed-in timeline lens |
| ref-2-drplus-overview.png | 1200×900 | OVERVIEW page layout, zoomed-out timeline lens, scrubber, bottom cards |
| ref-3-provider-home.jpg | 2576×1405 | LAYOUT ONLY for Provider Home (restyled with authentic theme) |
| ref-4-patient-home.jpg | 2576×1405 | LAYOUT ONLY for Patient Home (restyled with authentic theme) |
| ref-5-folder-style.png | 107×147 | SHAPE ONLY of patient folder (no measurements, no colors) |
| ref-X-gemini-overview.jpg | — | RETIRED — AI redraw with invented elements, do not use |

**Conflict rule:** authentic images (ref-1, ref-2) win over Gemini renders. Image content (names, clinical values, "Cardiology", IDs) is illustrative, never product content. Typos in images ("Diagnosys", "Imagings", "2 Mao", "Mays") never copied.

---

## 18. CODE CONVENTIONS

- File header: `'use client';` then long comment block explaining *why*, before imports
- Import order: react → next → third-party → `@/…` local
- Path alias: `@/*` → `./src/*`
- No raw color literals outside token file; use `var(--color-*)` classes
- No user-facing string literals in components; all from copy deck via `getDictionary(locale)`
- RTL via logical CSS properties (`margin-inline-start`, `inset-inline-end`, `text-align: start`) — never `left`/`right`
- Every page/tab has loading, empty, error, permission-denied, saving states — never blank
- Components never import seed or fixture files
- Every clinical write through Server Action under RLS
- Touch targets ≥44px, visible focus, reduced motion respected
- Token codegen: `scripts/generate-tokens.mjs` reads `docs/design/tokens.json`, writes `src/styles/tokens.generated.{css,ts}`

---

## 19. DECISIONS SUMMARY (PACK.md §2)

### Locked (2.1)
- Stack: Next.js App Router + TS strict + Tailwind v4 + Neon (Postgres, Auth, RLS, Storage) + Zod + D3 + motion + Vitest + Playwright. GSAP forbidden unless provably impossible with motion (new ADR required). One backend only.
- Dual-sided: staff (clinic app) + patients (patient app), different route groups
- No role switcher anywhere in UI
- All clinical writes through server under RLS
- Timeline is projection over `care_events` index; DB tables source of truth
- Patient workspace tabs: Overview \| AI Analytics \| Visits \| Medications \| Labs \| Imaging \| Allergies \| Genetics
- Arabic + English from day one, RTL via logical properties
- UI text from copy deck only
- No gamification in Core
- AI assists, never decides

### Open (2.2, resolved unless noted)
- D1 Arabic+English: yes (ADR-0006)
- D2 Overview top-right: MetricsStrip (ADR-0008)
- D3 Provider Home: layout from ref-3 restyled (ADR-0010)
- D4 Folder colors: neutral bodies (ADR-0007)
- D5 Frame margin: fills viewport (ADR-0009)
- D6 Icon rail: omitted (pack default), overridden by ADR-0010 to include 2 icons
- D7 Stats: 4 tiles (ADR-0010)
- D8 Drug catalog: OPEN
- D9 OCR provider+consent: OPEN
- D10 Hosting+legal: deferred
- D11 Telehealth/payments/WhatsApp: deferred
- D12 Staff+patient = two accounts (ADR-0002)

---

## 20. ACCEPTED RISKS (ADR-0011)

1. Hero clinical story ships unreviewed by clinician — visual gates compare against unsigned-off synthetic data
2. D8 and D9 still open (needed only at OCR slice)
3. D10 and D11 deferred to post-production — no real patient data before D10 clears

---

**End of PROJECT_REFERENCE.md — This file contains every architectural, data, component, page, route, design, authorization, timeline, demo-data, testing, and deployment detail of the Umbrella System project.**
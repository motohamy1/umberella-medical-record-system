# AGENT\_BRIEF — Umbrella Clinic Platform (v2 direction)

&gt; Read fully before doing anything. Communicate with the owner in Egyptian Arabic.

&gt; Code, identifiers, commits and docs in English.

## 0. Ground rules for the agent

1. **Phase 0 is mandatory:** audit the repo + `PROJECT_[REFERENCE.md](http://REFERENCE.md)`, then deliver an

   audit report and a stack recommendation. **Write no feature code until the owner approves.**

2. Work in small, reviewable PRs, one milestone at a time. After each milestone: demo steps,

   what changed, what's next. Wait for approval before the next milestone.

3. Never hardcode a specialty, clinic shape, schedule, or rule. If you are about to write

   `if specialty === ...` or a fixed time, stop. It must be configuration/data.

4. Every automated action (bot, rules engine) is logged, attributable, and reversible where possible.

5. No real patient data until the compliance gate (§11) is closed. Demo data only.

6. When unsure about product behavior, ask the owner. Do not invent.

## 1. Product vision (one paragraph)

A **digital clinic manager for Egypt**. Any doctor/clinic admin, of any specialty and any shape

(solo doctor, one doctor with several branches, multi-doctor center), signs up, *describes how

their clinic works* (by talking or by choosing from ready options), and the platform turns that

into a living configuration that **actually runs the clinic day**: it accepts bookings from the

secretary and from WhatsApp/Telegram, places each one in the right slot, and reacts instantly to

the unexpected (doctor late, day cancelled, urgent case, no-show) by re-planning the day and

notifying affected patients. Nothing breaks. The goal: the doctor feels it is easier, faster and

cheaper than the notebook + phone calls.

## 2. Scope of this version

### IN

- Self-serve registration + 7-day free trial (no billing).

- Conversational + step-based onboarding producing a **Clinic Operating Profile**.

- Configuration layer: organizations, branches, providers, staff roles, working hours,

  exceptions, visit types, booking rules, specialty templates.

- Scheduling engine (slot-based, queue-based, hybrid) and a live day board.

- Real-time disruption handling (late, cancel day, urgent, no-show, early finish).

- Booking bot over a **channel adapter layer** (Telegram first, WhatsApp Cloud API next).

- Bot autonomy levels per clinic.

- Notifications/reminders through the same channels.

- UI in **Arabic (RTL) and English (LTR)** as a user setting. Clinical free text stays in whatever

  language the doctor types (never auto-translate, never constrain by UI language).

- Optional lightweight **no-login patient status link** (see queue position / appointment time).

- Specialty-agnostic. OB/GYN exists **only as seed/demo data**.

### OUT (remove or disable)

- **Patient login / patient portal / patient accounts**: delete routes, auth roles, RLS policies,

  UI and tests related to patients signing in. Patients interact only via chat channels + the

  optional status link.

- **Payments, cash, receipts, expenses, accounting, insurance billing**: remove anything existing.

  Keep only `price` on visit types as **informational** (bot may tell patients the fee).

- **Subscription plans / billing**: only a trial flag + expiry date for now.

- Medical-record features (OCR, AI extraction, timeline, tabs): \*\*keep as-is, do not extend, do not

  break.** Make sure they no longer assume OB/GYN where trivial; otherwise leave for later.

- Market: Egypt only (timezone Africa/Cairo, +20 phones, EGP, Egyptian Arabic copy).

## 3. Phase 0 deliverables (before any code)

1. **Audit report** (`docs/[AUDIT.md](http://AUDIT.md)`):

   - What exists and works / what is demo-only / what is broken.

   - Every place that hardcodes OB/GYN or a single-clinic assumption.

   - Everything to delete per §2 OUT (list files/tables/routes).

   - Production blockers: local file storage (`.data/store.json`, `.data/ocr_sessions.json`),

     mock password reset, tests in `.gitignore`, stray files (`.tmp-projects.json`), generic README,

     missing CI/monitoring/backups/rate limiting.

2. **Stack recommendation** (`docs/[STACK.md](http://STACK.md)`): evaluate the current stack (Next.js + Supabase/Postgres

   + Vercel). Recommend keep or change per layer with reasons, especially for: background jobs &amp;

   scheduled tasks (reminders, re-planning), realtime updates for the day board, webhook handling for

   chat channels, LLM provider for Arabic understanding, file storage, i18n. If changing anything,

   give migration cost. **Wait for owner's decision.**

3. **Milestone plan** with estimates, following §12.

## 4. Core domain model (configuration layer)

All tables tenant-scoped by `org_id` with RLS. Suggested (adapt after audit):

| Table | Purpose / key fields |

|---|---|

| `organizations` | name, type (solo / multi_branch / center), trial_ends_at, locale default, timezone |

| `branches` | org_id, name, area, address, map_url, phone |

| `providers` | org_id, user_id (nullable), display_name, specialty_id, languages |

| `provider_branches` | provider_id, branch_id |

| `memberships` | user_id, org_id, role (owner, admin, doctor, secretary, nurse), branch scope |

| `specialties` | key, name_ar, name_en (data, not code) |

| `specialty_templates` | specialty_id, default visit types, default rules, default custom fields (JSON) |

| `visit_types` | org/provider, name_ar/en, duration_min, price_egp (info only), color, requires_prior_visit, bookable_by_bot |

| `working_hours` | provider_id, branch_id, weekday, start, end, booking_mode, capacity |

| `schedule_exceptions` | provider/branch, date range, type (off, reduced hours, extra session), reason |

| `booking_rules` | scope (org/provider/branch), JSON rules validated by schema (see §5) |

| `automation_settings` | org_id, bot_autonomy_level, notification toggles, reminder timing |

| `rules` | event → condition → action definitions (see §7) |

| `custom_fields` | entity, schema (JSON Schema), scope |

| `channel_accounts` | org_id, channel (telegram/whatsapp), credentials ref, phone/bot id |

| `contacts` | org_id, phone (E.164), name, channel ids, **no medical file yet** |

| `appointments` | org_id, branch_id, provider_id, visit_type_id, contact_id, patient_id (nullable), start/end or queue_number, status, source (secretary/bot/telegram/whatsapp/link), created_by_actor, confirmation_state |

| `appointment_events` | full history of every change (who/what/why), enables undo |

| `day_sessions` | provider+branch+date: planned start, actual start, delay_min, state (not_started/running/paused/finished/cancelled) |

| `pending_actions` | items awaiting human approval (from bot/rules), with expiry |

| `onboarding_sessions` | conversation transcript, extracted draft profile, step state |

Existing `appointments` must gain `provider_id`, `branch_id`, `visit_type_id`, `duration`, `source`.

### Contact vs Patient (important)

- A booking creates/links a **contact** (name + phone from bot or secretary), **not** a patient file.

- A **patient file** is created only **after the visit is marked done** (status `completed`).

- After a completed visit with a new contact, prompt the doctor (in-app and optionally via bot, end

  of visit or end-of-day summary): *"Create a file for [name]? Add anything?"* → Create / Create +

  add details / Skip. Prefill with what the bot collected.

- No-shows never create files.

## 5. Scheduling engine

Single service; **every** booking path (secretary UI, bot, link, rules) goes through it.

- Modes per working-hours block: `slots` (fixed times), `queue` (arrival order / numbered),

  `hybrid` (appointments + walk-in queue), `waves` (reuse existing wave-queue logic).

- Inputs: provider, branch, date, visit type, contact, urgency, source.

- Validates: working hours, exceptions, visit duration, daily/session capacity, reserved urgent

  slots, buffers, follow-up windows (e.g. free follow-up within N days → visit type auto-chosen),

  duplicate booking for same contact, min notice, max days ahead.

- Outputs: `confirmed` | `pending_approval` (with reason) | `rejected` (with alternatives: next 3

  available options).

- `findAvailability(query)` used by bot and UI. Must be fast (&lt;300 ms) and timezone-correct

  (Africa/Cairo, DST-safe).

- Expected-time estimation: use rolling actual average durations per provider+visit type

  (from `actual_start/actual_end`), fall back to configured duration.

- Concurrency-safe (DB constraints / transactional locking) — two channels must never take the same slot.

Booking rules JSON (validated with a schema, editable in UI and through conversation), e.g.:

\`\`\`json

{ "daily_capacity": 25, "urgent_reserved": 3, "min_notice_minutes": 60,

  "max_days_ahead": 21, "followup_free_within_days": 14, "allow_overbook": false }

\`\`\`

## 6. Live day board & disruption handling

Real-time board for secretary/doctor per branch: today's list/queue, states (booked, arrived,

waiting, in-visit, done, no-show, cancelled), live delay, expected times.

Disruptions and default behavior:

| Event | How reported | Platform reaction |

|---|---|---|

| Doctor late X min | doctor WhatsApp/Telegram message to bot ("هتأخر ساعة"), secretary button, in-app button | shift expected times, notify affected patients with new time (auto) |

| Doctor arrived / started | button or message | recalc, update status link |

| Day/session cancelled | same | **always needs approval**: propose alternative days, bulk-offer reschedule to patients, track replies |

| Urgent case | secretary/doctor | use reserved urgent slot, else insert & notify only affected |

| No-show | auto after grace period or button | advance queue, notify next |

| Early finish / extra session | same | open slots, optionally notify waitlist |

Doctor messages to the bot are recognized by the doctor's registered number; parse intent

(late/cancel/arrived/finished) and confirm back before applying big actions.

## 7. Rules & automation engine ("smart & dynamic")

- Event → condition → action, stored as data, editable from UI templates in plain language

  (e.g. "If doctor is late more than 20 min → notify patients after the current one").

- Events: booking\_created, booking\_cancelled, day\_started, delay\_reported, no\_show, visit\_completed,

  day_ended, reminder_due.

- Actions: notify contact, notify staff, create pending action, shift schedule, suggest reschedule.

- Ship a starter set of sensible default rules per specialty template.

- **Insights (lightweight):** average real duration per visit type, no-show rate per contact

  (flag repeat no-shows), busiest days. Feed them as *suggestions* in settings

  ("Your follow-ups actually take 11 min, set 10?"). Never change config without consent.

## 8. Bot autonomy levels (per clinic setting, default = 2)

1. **Suggest only:** bot gathers request, proposes slot → creates `pending_action`; staff approves

   in one tap; bot then confirms to patient.

2. **Auto within rules (default):** bookings that pass all rules are confirmed instantly;

   exceptions (over capacity, urgent, outside hours, flagged contact, cancel-day) → pending approval.

3. **Fully automatic:** bot books, reschedules and notifies; doctor gets a summary.

At every level: cancelling a whole day or mass reschedule always needs human approval; every bot

action is logged in `appointment_events` with an **undo** window (e.g. 10 min) in the UI.

## 9. Channels & the booking bot

### Channel adapter layer

`ChannelAdapter` interface: `receive(webhook) → NormalizedMessage`, `send(to, message)`,

`sendTemplate(...)`, buttons/quick replies abstraction. Implementations:

1. **Telegram Bot API** — first, free, used for demo and testing.

2. **WhatsApp Business Cloud API (official)** — production target. Design for its rules:

   free-form replies inside the 24h customer-service window; outside it, pre-approved templates

   (e.g. reminders, rescheduling). Verify current Meta pricing/rules yourself before implementing.

3. Leave room for SMS later.

- **Do not use unofficial WhatsApp libraries (Baileys, whatsapp-web.js) in production** (ban risk).

  A dev-only adapter is acceptable only if clearly isolated and disabled in production.

- Cost control: one reminder per appointment by default (timing configurable), per-clinic toggle,

  prefer patient-initiated conversations, buttons to minimize message count.

### Bot behavior

- Understands Egyptian Arabic (incl. Franco-Arabic) and English: book, reschedule, cancel,

  ask fee/address/hours, "what's my turn?".

- LLM for **intent + slot extraction only**; all decisions go through the scheduling engine

  (the LLM never invents availability). Structured output validated with a schema.

- Identifies returning contacts by phone; asks only name + visit type for new ones.

- Offers real available options as buttons; confirms; sends confirmation + status link.

- Hands off to a human (secretary inbox in the app) for: complaints, medical questions,

  emergencies (reply with emergency guidance and clinic phone), low confidence, or patient request.

- Never gives medical advice. Fee answers come from `visit_types.price_egp`.

- Data minimization to LLM: no medical history, only the message + needed scheduling context.

- Staff inbox: see all conversations, take over, return to bot.

## 10. Onboarding (registration → live clinic in \~10 minutes)

- Sign up with phone + OTP (email optional); create organization; 7-day trial starts.

- **Two modes, switchable at any time, same underlying draft profile:**

  - **Conversational:** admin types or speaks (voice note → transcription) in Arabic/English, e.g.

    "بكشف سبت وتلات في المعادي من 6 لـ 10، الكشف ربع ساعة والاستشارة ببلاش خلال أسبوعين، وبحجز بالدور".

    LLM extracts to the profile schema, asks follow-up questions for missing/ambiguous items.

  - **Guided steps:** specialty → clinic shape → branches → providers → working hours → visit types &amp;

    durations & fees → booking mode & rules → staff invites (secretary/nurse with roles) →

    channels (connect Telegram/WhatsApp) → bot autonomy level → reminders.

- Choosing a specialty preloads its template (editable).

- **Review screen** showing the full Clinic Operating Profile in human language + a preview of a

  generated week schedule; nothing goes live until the admin confirms.

- Optional **sandbox**: try the profile with fake bookings, then "start fresh" with real data.

- Settings later editable both ways (chat "خلّي الخميس لحد 9 بس" or forms).

- Import existing contacts from Excel/CSV (simple column mapping).

## 11. Production readiness & compliance

- Remove all local-file persistence; DB + object storage only. Real password reset/OTP.

- 2FA option for owners/doctors. Session hardening. Rate limiting on auth and webhooks.

  Webhook signature verification.

- RLS tests in CI; tests tracked in git (fix `.gitignore`); staging environment; migrations versioned.

- Monitoring/error tracking, structured logs, daily backups + restore test.

- Performance: test on mid-range Android over 3G; keep day board light.

- Egyptian Personal Data Protection Law 151/2020: health data = sensitive. Consent capture for

  contacts via bot (short notice + link to privacy policy), data-processing records, retention policy,

  deletion on request. **Real patient data only after legal review (existing D10 gate).**

- LLM calls: minimize data, strip identifiers where possible, log provider per call; keep existing

  provenance/audit design.

- Accessibility & i18n: full RTL/LTR mirroring, Arabic numerals option, date/time in Cairo tz, all

  strings in translation files (no hardcoded text).

## 12. Milestones (suggested order)

- **M0 – Audit & stack decision** (§3). Owner approval.

- **M1 – Cleanup:** remove patient portal/auth, payments, hardcoded OB/GYN; fix storage, tests,

  repo hygiene; i18n foundation (ar/en toggle).

- **M2 – Configuration layer + specialty templates + seed demo** (OB/GYN demo org, plus at least one

  non-OB demo, e.g. pediatrics or dermatology, to prove genericity).

- **M3 – Scheduling engine + secretary booking UI + live day board** (realtime).

- **M4 – Onboarding** (guided steps first, then conversational on the same schema, review screen,

  trial).

- **M5 – Channel layer + Telegram bot** (booking, reschedule, cancel, FAQ, handoff, status link,

  doctor commands for delay/cancel).

- **M6 – Disruptions + rules engine + autonomy levels + pending approvals + undo.**

- **M7 – Contact→patient file flow after completed visit; reminders; insights suggestions.**

- **M8 – WhatsApp Cloud API adapter + production hardening (§11) + pilot with 2–3 real clinics.**

## 13. Acceptance scenarios (must pass as demos/tests)

1. A new dermatologist with 2 branches signs up and is live in under 10 minutes using only chat.

2. A multi-doctor center configures 3 providers with different hours; bookings never cross.

3. Bot (Telegram) books "عايز أحجز كشف يوم الحد بالليل" → offers real slots → confirms; appears on

   the day board instantly.

4. Secretary and bot try the same last slot simultaneously → exactly one succeeds.

5. Doctor messages "هتأخر 40 دقيقة" → times shift, affected patients notified, board updated.

6. Doctor cancels Tuesday → approval requested → patients offered alternatives → replies tracked.

7. Daily capacity reached → bot proposes next day; at autonomy level 1 everything waits for approval.

8. New contact no-shows → no patient file. New contact completes visit → doctor prompted to create file.

9. Switch UI to English → whole app LTR; Arabic clinical notes remain intact.

10. Trial expires after 7 days → read-only with clear message (no billing).

## 14. Definition of done (each milestone)

Typed code, migrations, RLS policies + tests, unit tests for engine logic, i18n strings ar/en,

updated `PROJECT_[REFERENCE.md](http://REFERENCE.md)`, demo script, no hardcoded specialty/clinic logic.


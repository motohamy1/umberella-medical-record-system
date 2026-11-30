# Umbrella Clinic Platform (v2) — Pilot Launch & Compliance Checklist

> Gate before onboarding the first 2–3 real Egyptian clinics with real patient data (per `AGENT_BRIEF.md` §11 & §13).

---

## 1. Required Production Environment Variables (Vercel)

| Variable | Purpose | Required |
|---|---|---|
| `DATABASE_URL` | Neon Postgres pooled connection string | Yes |
| `NEON_AUTH_BASE_URL` / `NEON_AUTH_COOKIE_SECRET` | Managed Better Auth (staff only) | Yes |
| `GEMINI_API_KEY` | Gemini 2.5 Flash (onboarding + bot intent extraction) | Yes |
| `SIGNED_MEDIA_SECRET` | HMAC-SHA256 media signing secret (min 16 chars; fails fast if unset) | Yes |
| `CHANNEL_ENCRYPTION_KEY` | AES-256-GCM key for encrypting Telegram/WhatsApp tokens at rest | Yes |
| `CRON_SECRET` | Protects `/api/cron/reminders` | Yes |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Distributed webhook & auth rate limiting | Recommended |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` | Cloudflare R2 private media storage | Yes (for OCR/imaging) |
| `META_APP_SECRET` | Meta WhatsApp Cloud API `X-Hub-Signature-256` verification | Yes (for WhatsApp) |
| `EGYPT_SOVEREIGN_REGION`, `DPO_CONTACT` | Egypt PDPL 151/2020 compliance gate metadata | Yes (before real PHI) |

---

## 2. WhatsApp Cloud API Setup (Meta Business Manager)
1. Register clinic phone number on official **Meta WhatsApp Business Cloud API** (never Baileys / unofficial clients).
2. Submit and get approval for 3 **Utility** templates (`ar_EG` & `en_US`):
   - `appointment_reminder` (~$0.0036 / ~0.19 EGP per delivered message in Egypt)
   - `delay_notice`
   - `day_cancelled_reschedule`
3. Connect the channel in `/clinic/inbox` → copy webhook URL `/api/webhooks/whatsapp/<accountId>` + Verify Token into Meta App Dashboard → subscribe to `messages`.

---

## 3. Infrastructure & Backup Verification
- [ ] Enable Neon **Point-in-Time Recovery (PITR)** daily backups and run one test branch restore.
- [ ] Schedule `/api/cron/reminders` every 15–30 minutes via Vercel Cron or Inngest with `Authorization: Bearer $CRON_SECRET`.
- [ ] Enable 2FA for clinic owners/doctors in Neon Auth.
- [ ] Verify `/dev/data` and `/dev/gallery` return `404` in production (`NODE_ENV=production`).
- [ ] Smoke-test `/clinic/board` and `/status/[token]` on a mid-range Android device over throttled 3G.

---

## 4. Egypt PDPL Law 151/2020 Legal Gate (D10)
- [ ] Review `/privacy` policy with legal counsel and confirm DPO contact details.
- [ ] Confirm hosting region decision under Egypt Law 151/2020 Art. 14/16 before entering real patient PHI.
- [ ] Verify contact deletion on request (`deleteContactOnRequestAction`) and consent tracking (`contacts.pdpl_consent_at`).

---

## 5. Acceptance Scenarios Sign-Off (`AGENT_BRIEF.md` §13)
1. New dermatologist with 2 branches onboarded via `/onboarding` chat + guided review in <10 min.
2. Multi-doctor center (`org-demo-derm`) with separate provider hours; bookings never cross.
3. Bot books `"عايز أحجز كشف يوم الحد بالليل"` → real slots → confirmed on `/clinic/board` + `/status/[token]`.
4. Concurrent booking race on same last slot → Postgres `EXCLUDE USING gist` lets exactly 1 win (verified by `tests/integration/m3-concurrency.test.ts`).
5. Doctor messages `"هتأخر 40 دقيقة"` → `day_sessions` shifted, affected contacts notified, board & status link updated.
6. Doctor cancels day → mandatory `pending_actions` approval → bulk reschedule alternatives offered on approval.
7. Daily capacity reached → next-day alternatives proposed; autonomy level 1 queues bookings for approval.
8. New contact no-shows → zero patient file; completed visit → doctor prompted to create file on `/clinic/board`.
9. UI toggle AR (RTL) ↔ EN (LTR) persists cleanly; clinical free text stays untouched.
10. Trial expires after 7 days → read-only status (`computeTrialStatus`) with clear message and zero billing UI.

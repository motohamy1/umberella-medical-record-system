import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { neon } from '@neondatabase/serverless';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run demo seed in production.');
  process.exit(1);
}

const envLocal = path.join(process.cwd(), '.env.local');
if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal });
else dotenv.config();

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const sql = neon(url);

const SPECIALTIES = [
  {
    id: 'spec-dermatology',
    key: 'dermatology',
    nameAr: 'جلدية وتجميل',
    nameEn: 'Dermatology & Aesthetics',
    icon: 'sparkles',
    visitTypes: [
      { nameAr: 'كشف جلدية', nameEn: 'Dermatology Consultation', durationMin: 15, priceEgp: 450, color: '#0F6B6E', requiresPriorVisit: false, bookableByBot: true },
      { nameAr: 'استشارة متابعة', nameEn: 'Follow-up Visit', durationMin: 10, priceEgp: 0, color: '#2E7D67', requiresPriorVisit: true, bookableByBot: true },
      { nameAr: 'جلسة ليزر / إجراء', nameEn: 'Laser / Procedure Session', durationMin: 30, priceEgp: 900, color: '#6B4E9B', requiresPriorVisit: false, bookableByBot: true },
    ],
    bookingRules: { daily_capacity: 24, urgent_reserved: 2, min_notice_minutes: 60, max_days_ahead: 30, followup_free_within_days: 14, allow_overbook: false, buffer_minutes_between_visits: 5 },
  },
  {
    id: 'spec-pediatrics',
    key: 'pediatrics',
    nameAr: 'أطفال وحديثي الولادة',
    nameEn: 'Pediatrics & Neonatology',
    icon: 'baby',
    visitTypes: [
      { nameAr: 'كشف أطفال', nameEn: 'Pediatric Consultation', durationMin: 15, priceEgp: 400, color: '#2B6CB0', requiresPriorVisit: false, bookableByBot: true },
      { nameAr: 'إعادة متابعة', nameEn: 'Free Revisit', durationMin: 10, priceEgp: 0, color: '#2E7D67', requiresPriorVisit: true, bookableByBot: true },
      { nameAr: 'تطعيم / متابعة نمو', nameEn: 'Vaccination / Growth Check', durationMin: 15, priceEgp: 250, color: '#9F5808', requiresPriorVisit: false, bookableByBot: true },
    ],
    bookingRules: { daily_capacity: 30, urgent_reserved: 4, min_notice_minutes: 30, max_days_ahead: 14, followup_free_within_days: 7, allow_overbook: false, buffer_minutes_between_visits: 0 },
  },
  {
    id: 'spec-obgyn',
    key: 'obgyn',
    nameAr: 'نساء وتوليد',
    nameEn: 'Obstetrics & Gynecology',
    icon: 'heart-pulse',
    visitTypes: [
      { nameAr: 'كشف شامل', nameEn: 'Full Consultation', durationMin: 15, priceEgp: 500, color: '#D96B6B', requiresPriorVisit: false, bookableByBot: true },
      { nameAr: 'متابعة / استشارة', nameEn: 'Follow-up Visit', durationMin: 10, priceEgp: 0, color: '#2E7D67', requiresPriorVisit: true, bookableByBot: true },
      { nameAr: 'سونار / فحص', nameEn: 'Ultrasound Exam', durationMin: 20, priceEgp: 350, color: '#6B4E9B', requiresPriorVisit: false, bookableByBot: true },
    ],
    bookingRules: { daily_capacity: 25, urgent_reserved: 3, min_notice_minutes: 60, max_days_ahead: 21, followup_free_within_days: 14, allow_overbook: false, buffer_minutes_between_visits: 0 },
  },
  {
    id: 'spec-internal',
    key: 'internal_medicine',
    nameAr: 'باطنة وسكر',
    nameEn: 'Internal Medicine',
    icon: 'stethoscope',
    visitTypes: [
      { nameAr: 'كشف باطنة', nameEn: 'Internal Medicine Consult', durationMin: 20, priceEgp: 400, color: '#0F6B6E', requiresPriorVisit: false, bookableByBot: true },
      { nameAr: 'استشارة ومراجعة تحاليل', nameEn: 'Follow-up & Lab Review', durationMin: 10, priceEgp: 0, color: '#2B6CB0', requiresPriorVisit: true, bookableByBot: true },
    ],
    bookingRules: { daily_capacity: 20, urgent_reserved: 2, min_notice_minutes: 60, max_days_ahead: 21, followup_free_within_days: 14, allow_overbook: false, buffer_minutes_between_visits: 0 },
  },
  {
    id: 'spec-dental',
    key: 'dental',
    nameAr: 'أسنان',
    nameEn: 'Dentistry',
    icon: 'smile',
    visitTypes: [
      { nameAr: 'كشف وتشخيص', nameEn: 'Dental Exam', durationMin: 20, priceEgp: 300, color: '#1C649C', requiresPriorVisit: false, bookableByBot: true },
      { nameAr: 'جلسة علاج / حشو', nameEn: 'Treatment Session', durationMin: 45, priceEgp: 1200, color: '#0F6B6E', requiresPriorVisit: false, bookableByBot: false },
    ],
    bookingRules: { daily_capacity: 14, urgent_reserved: 2, min_notice_minutes: 120, max_days_ahead: 30, followup_free_within_days: 7, allow_overbook: false, buffer_minutes_between_visits: 10 },
  },
  {
    id: 'spec-orthopedics',
    key: 'orthopedics',
    nameAr: 'عظام ومفاصل',
    nameEn: 'Orthopedics',
    icon: 'bone',
    visitTypes: [
      { nameAr: 'كشف عظام', nameEn: 'Orthopedic Consultation', durationMin: 15, priceEgp: 500, color: '#3E5052', requiresPriorVisit: false, bookableByBot: true },
      { nameAr: 'إعادة ومراجعة أشعة', nameEn: 'Follow-up & Imaging Review', durationMin: 10, priceEgp: 0, color: '#2E7D67', requiresPriorVisit: true, bookableByBot: true },
    ],
    bookingRules: { daily_capacity: 24, urgent_reserved: 3, min_notice_minutes: 60, max_days_ahead: 21, followup_free_within_days: 14, allow_overbook: false, buffer_minutes_between_visits: 0 },
  },
];

async function main() {
  // 1. Seed specialties + templates
  for (const s of SPECIALTIES) {
    await sql`
      INSERT INTO specialties (id, key, name_ar, name_en, icon)
      VALUES (${s.id}, ${s.key}, ${s.nameAr}, ${s.nameEn}, ${s.icon})
      ON CONFLICT (key) DO UPDATE SET name_ar = EXCLUDED.name_ar, name_en = EXCLUDED.name_en, icon = EXCLUDED.icon
    `;
    await sql`
      INSERT INTO specialty_templates (id, specialty_id, default_visit_types, default_booking_rules)
      VALUES (${`tpl-${s.key}`}, ${s.id}, ${JSON.stringify(s.visitTypes)}::jsonb, ${JSON.stringify(s.bookingRules)}::jsonb)
      ON CONFLICT (specialty_id) DO UPDATE SET
        default_visit_types = EXCLUDED.default_visit_types,
        default_booking_rules = EXCLUDED.default_booking_rules,
        updated_at = NOW()
    `;
  }

  // 2. Demo Org A: Dermatology Multi-Doctor Center (proves non-OB/GYN genericity)
  await sql`
    INSERT INTO organizations (id, name, type, default_locale, timezone)
    VALUES ('org-demo-derm', 'Cairo Skin & Laser Center (Demo)', 'center', 'ar', 'Africa/Cairo')
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, type = EXCLUDED.type
  `;

  await sql`
    INSERT INTO branches (id, org_id, name_ar, name_en, area, address, phone)
    VALUES ('br-derm-moh', 'org-demo-derm', 'فرع المهندسين', 'Mohandessin Branch', 'المهندسين', 'شارع جامعة الدول العربية', '+201001112233')
    ON CONFLICT (id) DO NOTHING
  `;

  await sql`
    INSERT INTO providers (id, org_id, display_name_ar, display_name_en, specialty_id, languages, phone)
    VALUES
      ('prv-derm-1', 'org-demo-derm', 'د. كريم سامي', 'Dr. Kareem Samy', 'spec-dermatology', ARRAY['ar','en'], '+201001112234'),
      ('prv-derm-2', 'org-demo-derm', 'د. ندى هاني', 'Dr. Nada Hany', 'spec-dermatology', ARRAY['ar','en'], '+201001112235')
    ON CONFLICT (id) DO NOTHING
  `;

  await sql`
    INSERT INTO provider_branches (org_id, provider_id, branch_id)
    VALUES
      ('org-demo-derm', 'prv-derm-1', 'br-derm-moh'),
      ('org-demo-derm', 'prv-derm-2', 'br-derm-moh')
    ON CONFLICT (provider_id, branch_id) DO NOTHING
  `;

  await sql`
    INSERT INTO visit_types (id, org_id, name_ar, name_en, duration_min, price_egp, color, requires_prior_visit, bookable_by_bot)
    VALUES
      ('vt-derm-1', 'org-demo-derm', 'كشف جلدية', 'Dermatology Consultation', 15, 450, '#0F6B6E', false, true),
      ('vt-derm-2', 'org-demo-derm', 'استشارة متابعة', 'Follow-up Visit', 10, 0, '#2E7D67', true, true),
      ('vt-derm-3', 'org-demo-derm', 'جلسة ليزر', 'Laser Session', 30, 900, '#6B4E9B', false, true)
    ON CONFLICT (id) DO NOTHING
  `;

  await sql`
    INSERT INTO working_hours (id, org_id, provider_id, branch_id, weekday, start_time, end_time, booking_mode, capacity)
    VALUES
      ('wh-derm-1', 'org-demo-derm', 'prv-derm-1', 'br-derm-moh', 6, '14:00', '18:00', 'slots', 16),
      ('wh-derm-2', 'org-demo-derm', 'prv-derm-1', 'br-derm-moh', 1, '14:00', '18:00', 'slots', 16),
      ('wh-derm-3', 'org-demo-derm', 'prv-derm-2', 'br-derm-moh', 0, '18:00', '22:00', 'queue', 20),
      ('wh-derm-4', 'org-demo-derm', 'prv-derm-2', 'br-derm-moh', 3, '18:00', '22:00', 'hybrid', 20)
    ON CONFLICT (id) DO NOTHING
  `;

  await sql`
    INSERT INTO booking_rules (id, org_id, scope_type, scope_id, rules)
    VALUES ('brul-derm-org', 'org-demo-derm', 'org', 'org-demo-derm', ${JSON.stringify(SPECIALTIES[0].bookingRules)}::jsonb)
    ON CONFLICT (org_id, scope_type, scope_id) DO NOTHING
  `;

  await sql`
    INSERT INTO automation_settings (id, org_id, bot_autonomy_level, reminders_enabled, reminder_hours_before, notify_on_delay, delay_threshold_min)
    VALUES ('auto-derm', 'org-demo-derm', 2, true, 24, true, 20)
    ON CONFLICT (org_id) DO NOTHING
  `;

  // 3. Demo Org B: OB/GYN Solo Doctor with 2 Branches (seed/demo only)
  await sql`
    INSERT INTO organizations (id, name, type, default_locale, timezone)
    VALUES ('org-demo-obgyn', 'Nile Women Care Clinic (Demo)', 'multi_branch', 'ar', 'Africa/Cairo')
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, type = EXCLUDED.type
  `;

  await sql`
    INSERT INTO branches (id, org_id, name_ar, name_en, area, address, phone)
    VALUES
      ('br-ob-maadi', 'org-demo-obgyn', 'فرع المعادي', 'Maadi Branch', 'المعادي', 'شارع 9 بجوار مترو المعادي', '+201002223344'),
      ('br-ob-nasr', 'org-demo-obgyn', 'فرع مدينة نصر', 'Nasr City Branch', 'مدينة نصر', 'شارع عباس العقاد', '+201002223355')
    ON CONFLICT (id) DO NOTHING
  `;

  await sql`
    INSERT INTO providers (id, org_id, display_name_ar, display_name_en, specialty_id, languages, phone)
    VALUES ('prv-ob-1', 'org-demo-obgyn', 'د. سلمى منصور', 'Dr. Salma Mansour', 'spec-obgyn', ARRAY['ar','en'], '+201002223366')
    ON CONFLICT (id) DO NOTHING
  `;

  await sql`
    INSERT INTO provider_branches (org_id, provider_id, branch_id)
    VALUES
      ('org-demo-obgyn', 'prv-ob-1', 'br-ob-maadi'),
      ('org-demo-obgyn', 'prv-ob-1', 'br-ob-nasr')
    ON CONFLICT (provider_id, branch_id) DO NOTHING
  `;

  await sql`
    INSERT INTO visit_types (id, org_id, name_ar, name_en, duration_min, price_egp, color, requires_prior_visit, bookable_by_bot)
    VALUES
      ('vt-ob-1', 'org-demo-obgyn', 'كشف شامل', 'Full Consultation', 15, 500, '#D96B6B', false, true),
      ('vt-ob-2', 'org-demo-obgyn', 'استشارة مجانية', 'Free Follow-up', 10, 0, '#2E7D67', true, true),
      ('vt-ob-3', 'org-demo-obgyn', 'سونار / فحص', 'Ultrasound Exam', 20, 350, '#6B4E9B', false, true)
    ON CONFLICT (id) DO NOTHING
  `;

  await sql`
    INSERT INTO working_hours (id, org_id, provider_id, branch_id, weekday, start_time, end_time, booking_mode, capacity)
    VALUES
      ('wh-ob-1', 'org-demo-obgyn', 'prv-ob-1', 'br-ob-maadi', 6, '18:00', '22:00', 'waves', 20),
      ('wh-ob-2', 'org-demo-obgyn', 'prv-ob-1', 'br-ob-maadi', 2, '18:00', '22:00', 'waves', 20),
      ('wh-ob-3', 'org-demo-obgyn', 'prv-ob-1', 'br-ob-nasr', 0, '17:00', '21:00', 'hybrid', 18),
      ('wh-ob-4', 'org-demo-obgyn', 'prv-ob-1', 'br-ob-nasr', 3, '17:00', '21:00', 'hybrid', 18)
    ON CONFLICT (id) DO NOTHING
  `;

  await sql`
    INSERT INTO booking_rules (id, org_id, scope_type, scope_id, rules)
    VALUES ('brul-ob-org', 'org-demo-obgyn', 'org', 'org-demo-obgyn', ${JSON.stringify(SPECIALTIES[2].bookingRules)}::jsonb)
    ON CONFLICT (org_id, scope_type, scope_id) DO NOTHING
  `;

  await sql`
    INSERT INTO automation_settings (id, org_id, bot_autonomy_level, reminders_enabled, reminder_hours_before, notify_on_delay, delay_threshold_min)
    VALUES ('auto-ob', 'org-demo-obgyn', 2, true, 24, true, 20)
    ON CONFLICT (org_id) DO NOTHING
  `;

  // 4. Demo contacts + today's appointments so the Live Day Board is not empty (re-seeded daily)
  await sql`DELETE FROM appointments WHERE id LIKE 'apt-demo-%'`;
  await sql`
    INSERT INTO contacts (id, org_id, phone, name)
    VALUES
      ('ct-demo-1', 'org-demo-obgyn', '+201111000001', 'منى عبد الرحمن'),
      ('ct-demo-2', 'org-demo-obgyn', '+201111000002', 'هدى السعيد'),
      ('ct-demo-3', 'org-demo-obgyn', '+201111000003', 'ياسمين عادل')
    ON CONFLICT (org_id, phone) DO NOTHING
  `;
  await sql`
    INSERT INTO appointments
      (id, org_id, branch_id, provider_id, visit_type_id, contact_id, booking_mode, session_date,
       start_at, end_at, duration_min, status, source, created_by_actor, confirmation_state, actual_start, actual_end)
    SELECT v.id, 'org-demo-obgyn', 'br-ob-nasr', 'prv-ob-1', v.vt, v.ct, 'slots',
           to_char((NOW() AT TIME ZONE 'Africa/Cairo')::date, 'YYYY-MM-DD'),
           (((NOW() AT TIME ZONE 'Africa/Cairo')::date + v.t::time) AT TIME ZONE 'Africa/Cairo'),
           (((NOW() AT TIME ZONE 'Africa/Cairo')::date + v.t::time) AT TIME ZONE 'Africa/Cairo') + (v.dur || ' minutes')::interval,
           v.dur, v.status, 'secretary', 'seed', 'confirmed',
           CASE WHEN v.status = 'completed' THEN (((NOW() AT TIME ZONE 'Africa/Cairo')::date + v.t::time) AT TIME ZONE 'Africa/Cairo') END,
           CASE WHEN v.status = 'completed' THEN (((NOW() AT TIME ZONE 'Africa/Cairo')::date + v.t::time) AT TIME ZONE 'Africa/Cairo') + INTERVAL '12 minutes' END
    FROM (VALUES
      ('apt-demo-1', 'vt-ob-1', 'ct-demo-1', '17:00', 15, 'completed'),
      ('apt-demo-2', 'vt-ob-2', 'ct-demo-2', '17:15', 10, 'waiting'),
      ('apt-demo-3', 'vt-ob-1', 'ct-demo-3', '17:30', 15, 'booked')
    ) AS v(id, vt, ct, t, dur, status)
  `;

  console.log('Seeded 6 specialty templates + 2 demo organizations (Dermatology Center + OB/GYN Multi-Branch) + 3 demo appointments for today.');
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

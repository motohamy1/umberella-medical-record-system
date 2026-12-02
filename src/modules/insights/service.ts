import crypto from 'node:crypto';
import { requireDb } from '@/data/db';
import { sendPatientChannelMessage } from '@/modules/channels/dispatcher';
import { formatCairoTime, weekdayOfDateKey } from '@/lib/timezone';
import {
  computeDurationSuggestions,
  flagRepeatNoShows,
  isEligibleForPatientFilePrompt,
  rankBusiestWeekdays,
  type BusiestWeekdayStat,
  type DurationSample,
  type DurationSuggestion,
  type RepeatNoShowContact,
} from './analytics';

type Row = Record<string, unknown>;
interface SqlRunner {
  query: (text: string, params?: unknown[]) => Promise<Row[]>;
}
function runner(): SqlRunner {
  return requireDb() as unknown as SqlRunner;
}
function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

export interface CompletedContactPrompt {
  appointmentId: string;
  contactId: string;
  contactName: string;
  contactPhone: string;
  completedAt: string;
}

export interface ClinicInsightsSnapshot {
  durationSuggestions: DurationSuggestion[];
  repeatNoShows: RepeatNoShowContact[];
  busiestWeekdays: BusiestWeekdayStat[];
}

export async function listCompletedContactsNeedingFile(
  orgId: string
): Promise<CompletedContactPrompt[]> {
  const rows = await runner().query(
    `SELECT a.id AS appointment_id, a.status, a.actual_end, a.updated_at,
            c.id AS contact_id, c.name, c.phone, c.patient_id, c.file_prompt_dismissed_at
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     WHERE a.org_id = $1 AND a.status = 'completed' AND c.patient_id IS NULL
       AND c.file_prompt_dismissed_at IS NULL
     ORDER BY COALESCE(a.actual_end, a.updated_at) DESC
     LIMIT 10`,
    [orgId]
  );

  const seen = new Set<string>();
  const prompts: CompletedContactPrompt[] = [];

  for (const r of rows) {
    const contactId = r.contact_id as string;
    if (seen.has(contactId)) continue;
    const eligible = isEligibleForPatientFilePrompt({
      status: r.status as string,
      contactId,
      patientId: (r.patient_id as string | null) ?? null,
      dismissedAt: (r.file_prompt_dismissed_at as string | null) ?? null,
    });
    if (!eligible) continue;
    seen.add(contactId);
    prompts.push({
      appointmentId: r.appointment_id as string,
      contactId,
      contactName: r.name as string,
      contactPhone: r.phone as string,
      completedAt: new Date((r.actual_end || r.updated_at) as string).toISOString(),
    });
  }

  return prompts;
}

export async function createPatientFileFromContact(params: {
  orgId: string;
  contactId: string;
  appointmentId: string;
  actor: string;
  primaryConcern?: string;
}): Promise<{ patientId: string; mrn: string }> {
  const db = runner();
  const apptRows = await db.query(
    `SELECT a.status, a.dependent_name, a.dependent_relation, a.chief_complaint,
            c.name, c.phone, c.patient_id,
            v.name_ar AS vt_ar, v.name_en AS vt_en
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     LEFT JOIN visit_types v ON v.id = a.visit_type_id
     WHERE a.id = $1 AND a.org_id = $2 AND c.id = $3
     LIMIT 1`,
    [params.appointmentId, params.orgId, params.contactId]
  );

  const row = apptRows[0];
  if (!row) throw new Error('Appointment or contact not found');
  if (row.status !== 'completed') {
    throw new Error('Patient files can only be created after a visit is marked completed.');
  }
  if (row.patient_id && !row.dependent_name) {
    return { patientId: row.patient_id as string, mrn: 'EXISTING' };
  }

  const patientId = makeId('pat');
  const mrn = `MRN-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
  const today = new Date().toISOString().slice(0, 10);
  const resolvedName = (row.dependent_name as string | null) || (row.name as string);
  const guardianName = row.dependent_name ? (row.name as string) : null;
  const relationship = row.dependent_name
    ? ((row.dependent_relation as string | null) || 'other')
    : 'self';
  const primaryConcern =
    params.primaryConcern?.trim() ||
    (row.chief_complaint as string | null) ||
    (row.vt_ar as string | null) ||
    (row.vt_en as string | null) ||
    'Initial clinic visit';

  await db.query(
    `INSERT INTO patients (id, org_id, mrn, name, sex, age, phone, guardian_name, relationship, status, primary_concern, last_visit_date)
     VALUES ($1, $2, $3, $4, 'Other', 0, $5, $6, $7, 'New', $8, $9)`,
    [
      patientId,
      params.orgId,
      mrn,
      resolvedName,
      row.phone as string,
      guardianName,
      relationship,
      primaryConcern,
      today,
    ]
  );

  if (!row.dependent_name) {
    await db.query(`UPDATE contacts SET patient_id = $2 WHERE id = $1 AND org_id = $3`, [
      params.contactId,
      patientId,
      params.orgId,
    ]);
  }

  await db.query(
    `UPDATE appointments SET patient_id = $2 WHERE id = $1 AND org_id = $3 AND patient_id IS NULL`,
    [params.appointmentId, patientId, params.orgId]
  );

  await db.query(
    `INSERT INTO appointment_events (id, org_id, appointment_id, event_type, actor, payload)
     VALUES ($1, $2, $3, 'patient_file_created', $4, $5::jsonb)`,
    [
      makeId('evt'),
      params.orgId,
      params.appointmentId,
      params.actor,
      JSON.stringify({ patientId, mrn }),
    ]
  );

  return { patientId, mrn };
}

export async function dismissPatientFilePrompt(orgId: string, contactId: string): Promise<void> {
  await runner().query(
    `UPDATE contacts SET file_prompt_dismissed_at = NOW() WHERE id = $1 AND org_id = $2`,
    [contactId, orgId]
  );
}

/**
 * Two-stage dynamic reminder dispatcher:
 * 1) T-24h Confirmation Check (20h..28h before visit) with Confirm / Reschedule / Cancel buttons.
 * 2) T-2h Arrival Reminder (0..2.5h before visit) with live delay-adjusted time & branch address.
 */
export async function dispatchDueReminders(orgId?: string): Promise<{ sentCount: number }> {
  const db = runner();
  const orgClause = orgId ? 'AND a.org_id = $1' : '';
  const args = orgId ? [orgId] : [];
  let sentCount = 0;

  // Stage 1: T-24h Confirmation Reminder
  const confirmRows = await db.query(
    `SELECT a.id, a.org_id, a.start_at, a.contact_id, a.session_date,
            c.name AS contact_name, c.phone AS contact_phone,
            o.name AS org_name,
            b.name_ar AS branch_ar
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     JOIN organizations o ON o.id = a.org_id
     JOIN branches b ON b.id = a.branch_id
     JOIN automation_settings s ON s.org_id = a.org_id
     WHERE s.reminders_enabled = TRUE
       AND s.reminder_24h_enabled = TRUE
       AND a.status = 'booked'
       AND a.reminder_24h_sent_at IS NULL
       AND a.start_at >= NOW() + INTERVAL '20 hours'
       AND a.start_at <= NOW() + INTERVAL '28 hours'
       ${orgClause}
     LIMIT 100`,
    args
  );

  for (const r of confirmRows) {
    const timeAr = formatCairoTime(r.start_at as string, 'ar');
    const text = `تذكير بموعدك غداً في ${r.org_name} (${r.branch_ar}) يوم ${r.session_date} الساعة ${timeAr}. هل تحضر في الموعد؟`;

    await sendPatientChannelMessage({
      orgId: r.org_id as string,
      appointmentId: r.id as string,
      contactId: r.contact_id as string,
      contactPhone: r.contact_phone as string,
      reason: 'reminder_24h_confirm',
      text,
      buttons: [
        { id: `rem_confirm:${r.id}`, label: 'هحضر في ميعادي' },
        { id: `rem_resched:${r.id}`, label: 'تغيير الميعاد' },
        { id: `rem_cancel:${r.id}`, label: 'إلغاء' },
      ],
    });

    await db.query(
      `UPDATE appointments SET reminder_24h_sent_at = NOW(), reminder_sent_at = COALESCE(reminder_sent_at, NOW()) WHERE id = $1`,
      [r.id]
    );
    sentCount++;
  }

  // Stage 2: T-2h Arrival Reminder (with live clinic delay & address)
  const arrivalRows = await db.query(
    `SELECT a.id, a.org_id, a.start_at, a.contact_id,
            c.name AS contact_name, c.phone AS contact_phone,
            o.name AS org_name,
            b.name_ar AS branch_ar, b.address AS branch_address,
            COALESCE(ds.delay_min, 0) AS delay_min
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     JOIN organizations o ON o.id = a.org_id
     JOIN branches b ON b.id = a.branch_id
     JOIN automation_settings s ON s.org_id = a.org_id
     LEFT JOIN day_sessions ds
       ON ds.provider_id = a.provider_id AND ds.branch_id = a.branch_id AND ds.session_date = a.session_date
     WHERE s.reminders_enabled = TRUE
       AND s.reminder_2h_enabled = TRUE
       AND a.status = 'booked'
       AND a.reminder_2h_sent_at IS NULL
       AND a.start_at > NOW()
       AND a.start_at <= NOW() + INTERVAL '150 minutes'
       ${orgClause}
     LIMIT 100`,
    args
  );

  for (const r of arrivalRows) {
    const delayMin = Number(r.delay_min || 0);
    const expectedIso = new Date(new Date(r.start_at as string).getTime() + delayMin * 60_000).toISOString();
    const timeAr = formatCairoTime(expectedIso, 'ar');
    const addr = r.branch_address ? ` (${r.branch_address})` : '';
    const delayNote = delayMin > 0 ? ` (محدّث بعد تأخير ${delayMin} دقيقة)` : '';
    const text = `تذكير: موعدك بعد قليل في ${r.org_name} - ${r.branch_ar}${addr} الساعة ${timeAr}${delayNote}. لو محتاج تلغي أو تغير ابعتلنا هنا.`;

    await sendPatientChannelMessage({
      orgId: r.org_id as string,
      appointmentId: r.id as string,
      contactId: r.contact_id as string,
      contactPhone: r.contact_phone as string,
      reason: 'reminder_2h_arrival',
      text,
    });

    await db.query(
      `UPDATE appointments SET reminder_2h_sent_at = NOW(), reminder_sent_at = NOW() WHERE id = $1`,
      [r.id]
    );
    sentCount++;
  }

  return { sentCount };
}

export async function getClinicInsights(orgId: string): Promise<ClinicInsightsSnapshot> {
  const db = runner();

  const [vtRows, noShowRows, dayRows] = await Promise.all([
    db.query(
      `SELECT v.id, v.name_ar, v.name_en, v.duration_min,
              ARRAY_AGG(EXTRACT(EPOCH FROM (a.actual_end - a.actual_start))::float8 / 60)
                FILTER (WHERE a.actual_start IS NOT NULL AND a.actual_end IS NOT NULL) AS mins
       FROM visit_types v
       LEFT JOIN appointments a ON a.visit_type_id = v.id AND a.status = 'completed'
       WHERE v.org_id = $1 AND v.is_active = TRUE
       GROUP BY v.id, v.name_ar, v.name_en, v.duration_min`,
      [orgId]
    ),
    db.query(
      `SELECT c.id AS contact_id, c.name, c.phone,
              COUNT(*) FILTER (WHERE a.status = 'no_show')::int AS no_shows,
              COUNT(*)::int AS total
       FROM contacts c
       JOIN appointments a ON a.contact_id = c.id
       WHERE c.org_id = $1
       GROUP BY c.id, c.name, c.phone
       HAVING COUNT(*) FILTER (WHERE a.status = 'no_show') >= 2`,
      [orgId]
    ),
    db.query(
      `SELECT session_date FROM appointments
       WHERE org_id = $1 AND session_date IS NOT NULL AND status != 'cancelled'
       LIMIT 500`,
      [orgId]
    ),
  ]);

  const samples: DurationSample[] = vtRows.map((r) => ({
    visitTypeId: r.id as string,
    nameAr: r.name_ar as string,
    nameEn: r.name_en as string,
    configuredMin: Number(r.duration_min),
    actualMinutes: Array.isArray(r.mins) ? (r.mins as unknown[]).map(Number) : [],
  }));

  const weekdayCounts = new Map<number, number>();
  for (const d of dayRows) {
    const wd = weekdayOfDateKey(d.session_date as string);
    weekdayCounts.set(wd, (weekdayCounts.get(wd) || 0) + 1);
  }

  return {
    durationSuggestions: computeDurationSuggestions(samples),
    repeatNoShows: flagRepeatNoShows(
      noShowRows.map((r) => ({
        contactId: r.contact_id as string,
        name: r.name as string,
        phone: r.phone as string,
        noShowCount: Number(r.no_shows),
        totalCount: Number(r.total),
      }))
    ),
    busiestWeekdays: rankBusiestWeekdays(weekdayCounts),
  };
}

export async function applyDurationSuggestion(
  orgId: string,
  visitTypeId: string,
  newDurationMin: number
): Promise<void> {
  if (newDurationMin < 5 || newDurationMin > 240) throw new Error('Invalid duration');
  await runner().query(
    `UPDATE visit_types SET duration_min = $3 WHERE id = $1 AND org_id = $2`,
    [visitTypeId, orgId, newDurationMin]
  );
}

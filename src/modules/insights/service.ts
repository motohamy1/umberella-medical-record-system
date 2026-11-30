import crypto from 'node:crypto';
import { requireDb } from '@/data/db';
import { telegramAdapter } from '@/modules/channels/telegram';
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
    `SELECT a.status, c.name, c.phone, c.patient_id
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     WHERE a.id = $1 AND a.org_id = $2 AND c.id = $3
     LIMIT 1`,
    [params.appointmentId, params.orgId, params.contactId]
  );

  const row = apptRows[0];
  if (!row) throw new Error('Appointment or contact not found');
  if (row.status !== 'completed') {
    throw new Error('Patient files can only be created after a visit is marked completed.');
  }
  if (row.patient_id) {
    return { patientId: row.patient_id as string, mrn: 'EXISTING' };
  }

  const patientId = makeId('pat');
  const mrn = `MRN-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
  const today = new Date().toISOString().slice(0, 10);

  await db.query(
    `INSERT INTO patients (id, org_id, mrn, name, sex, age, phone, status, primary_concern, last_visit_date)
     VALUES ($1, $2, $3, $4, 'Other', 0, $5, 'New', $6, $7)`,
    [
      patientId,
      params.orgId,
      mrn,
      row.name as string,
      row.phone as string,
      params.primaryConcern?.trim() || 'Initial clinic visit',
      today,
    ]
  );

  await db.query(`UPDATE contacts SET patient_id = $2 WHERE id = $1 AND org_id = $3`, [
    params.contactId,
    patientId,
    params.orgId,
  ]);

  await db.query(
    `UPDATE appointments SET patient_id = $2 WHERE contact_id = $1 AND org_id = $3 AND patient_id IS NULL`,
    [params.contactId, patientId, params.orgId]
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
 * Cost-controlled reminder dispatcher: sends AT MOST ONE reminder per booked appointment
 * when within the org's configured `reminder_hours_before` window.
 */
export async function dispatchDueReminders(orgId?: string): Promise<{ sentCount: number }> {
  const db = runner();
  const orgClause = orgId ? 'AND a.org_id = $1' : '';
  const args = orgId ? [orgId] : [];

  const dueRows = await db.query(
    `SELECT a.id, a.org_id, a.start_at, a.contact_id, a.status_token,
            c.name AS contact_name, c.phone AS contact_phone,
            o.name AS org_name,
            b.name_ar AS branch_ar
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     JOIN organizations o ON o.id = a.org_id
     JOIN branches b ON b.id = a.branch_id
     JOIN automation_settings s ON s.org_id = a.org_id
     WHERE s.reminders_enabled = TRUE
       AND a.status = 'booked'
       AND a.reminder_sent_at IS NULL
       AND a.start_at > NOW()
       AND a.start_at <= NOW() + (s.reminder_hours_before || ' hours')::interval
       ${orgClause}
     LIMIT 100`,
    args
  );

  let sentCount = 0;
  for (const r of dueRows) {
    const rowOrgId = r.org_id as string;
    const phone = r.contact_phone as string;
    const timeAr = formatCairoTime(r.start_at as string, 'ar');
    const text = `تذكير بموعدك في ${r.org_name} (${r.branch_ar}) الساعة ${timeAr}. لو محتاج تعدل أو تلغي الموعد ابعتلنا هنا.`;

    let channel = 'log';
    let deliveryStatus: 'sent' | 'failed' = 'sent';

    const conv = await db.query(
      `SELECT external_chat_id FROM bot_conversations
       WHERE org_id = $1 AND channel = 'telegram' AND contact_phone = $2
       ORDER BY last_message_at DESC LIMIT 1`,
      [rowOrgId, phone]
    );
    if (conv[0]?.external_chat_id) {
      const ch = await db.query(
        `SELECT credentials_ref FROM channel_accounts
         WHERE org_id = $1 AND channel = 'telegram' AND is_active = TRUE LIMIT 1`,
        [rowOrgId]
      );
      if (ch[0]?.credentials_ref) {
        channel = 'telegram';
        const res = await telegramAdapter.send(
          conv[0].external_chat_id as string,
          { text },
          ch[0].credentials_ref as string
        );
        deliveryStatus = res.ok ? 'sent' : 'failed';
      }
    }

    await db.query(
      `INSERT INTO notification_logs (id, org_id, appointment_id, contact_id, channel, recipient, message_text, reason, delivery_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'appointment_reminder', $8)`,
      [makeId('ntf'), rowOrgId, r.id, r.contact_id, channel, phone, text, deliveryStatus]
    );

    await db.query(`UPDATE appointments SET reminder_sent_at = NOW() WHERE id = $1`, [r.id]);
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

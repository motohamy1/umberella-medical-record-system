import crypto from 'node:crypto';
import { requireDb } from '@/data/db';
import { getClinicConfigurationSnapshot } from '@/modules/config/repository';
import { findAvailability } from '@/modules/scheduling/repository';
import { telegramAdapter } from '@/modules/channels/telegram';
import { addDaysToDateKey, cairoLocalToUtc, formatCairoTime } from '@/lib/timezone';
import {
  DEFAULT_UNDO_WINDOW_MINUTES,
  evaluateRules,
  isWithinUndoWindow,
  STARTER_ORG_RULES,
  type ClinicRule,
  type RuleEventType,
} from './rulesEngine';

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

export interface PendingActionRecord {
  id: string;
  orgId: string;
  actionType: 'approve_booking' | 'cancel_day' | 'bulk_reschedule' | 'urgent_overbook';
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  summaryAr: string;
  summaryEn: string;
  payload: Record<string, unknown>;
  requestedBy: string;
  decidedBy: string | null;
  createdAt: string;
}

export interface UndoableEventRecord {
  id: string;
  appointmentId: string;
  eventType: string;
  fromStatus: string | null;
  toStatus: string | null;
  actor: string;
  contactName: string | null;
  createdAt: string;
  canUndo: boolean;
}

export async function ensureOrgStarterRules(orgId: string): Promise<ClinicRule[]> {
  const db = runner();
  const existing = await db.query(
    `SELECT id, org_id, key, event, label_ar, label_en, condition, action, enabled
     FROM rules WHERE org_id = $1 ORDER BY created_at ASC`,
    [orgId]
  );

  if (existing.length === 0) {
    for (const r of STARTER_ORG_RULES) {
      await db.query(
        `INSERT INTO rules (id, org_id, key, event, label_ar, label_en, condition, action, enabled)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, TRUE)
         ON CONFLICT (org_id, key) DO NOTHING`,
        [
          makeId('rul'),
          orgId,
          r.key,
          r.event,
          r.labelAr,
          r.labelEn,
          JSON.stringify(r.condition),
          JSON.stringify(r.action),
        ]
      );
    }
    return ensureOrgStarterRules(orgId);
  }

  return existing.map((r) => ({
    id: r.id as string,
    orgId: r.org_id as string,
    key: r.key as string,
    event: r.event as RuleEventType,
    labelAr: r.label_ar as string,
    labelEn: r.label_en as string,
    condition: (r.condition as Record<string, unknown>) || {},
    action: (r.action as Record<string, unknown>) || {},
    enabled: Boolean(r.enabled),
  }));
}

export async function toggleOrgRule(orgId: string, ruleId: string, enabled: boolean): Promise<void> {
  await runner().query(`UPDATE rules SET enabled = $3 WHERE id = $1 AND org_id = $2`, [
    ruleId,
    orgId,
    enabled,
  ]);
}

async function dispatchContactNotification(params: {
  orgId: string;
  appointmentId?: string | null;
  contactId?: string | null;
  phone: string;
  messageText: string;
  reason: string;
}) {
  const db = runner();
  let channel = 'log';
  let deliveryStatus: 'queued' | 'sent' | 'failed' = 'sent';

  // If this contact has an active Telegram conversation + org has active Telegram account, deliver live
  const convRows = await db.query(
    `SELECT external_chat_id FROM bot_conversations
     WHERE org_id = $1 AND channel = 'telegram' AND contact_phone = $2
     ORDER BY last_message_at DESC LIMIT 1`,
    [params.orgId, params.phone]
  );
  if (convRows[0]?.external_chat_id) {
    const chRows = await db.query(
      `SELECT credentials_ref FROM channel_accounts
       WHERE org_id = $1 AND channel = 'telegram' AND is_active = TRUE LIMIT 1`,
      [params.orgId]
    );
    if (chRows[0]?.credentials_ref) {
      channel = 'telegram';
      const sent = await telegramAdapter.send(
        convRows[0].external_chat_id as string,
        { text: params.messageText },
        chRows[0].credentials_ref as string
      );
      deliveryStatus = sent.ok ? 'sent' : 'failed';
    }
  }

  await db.query(
    `INSERT INTO notification_logs (id, org_id, appointment_id, contact_id, channel, recipient, message_text, reason, delivery_status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      makeId('ntf'),
      params.orgId,
      params.appointmentId ?? null,
      params.contactId ?? null,
      channel,
      params.phone,
      params.messageText,
      params.reason,
      deliveryStatus,
    ]
  );
}

/**
 * Scenario #5: Doctor late X minutes → shift expected times on day_sessions + notify affected contacts.
 */
export async function reportDoctorDelay(params: {
  orgId: string;
  branchId: string;
  providerId: string;
  dateKey: string;
  delayMin: number;
  actor: string;
}): Promise<{ delayMin: number; notifiedCount: number }> {
  const db = runner();
  await db.query(
    `INSERT INTO day_sessions (id, org_id, provider_id, branch_id, session_date, delay_min, state, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'running', NOW())
     ON CONFLICT (provider_id, branch_id, session_date)
     DO UPDATE SET delay_min = EXCLUDED.delay_min, state = 'running', updated_at = NOW()`,
    [makeId('ds'), params.orgId, params.providerId, params.branchId, params.dateKey, params.delayMin]
  );

  const [config, orgRules] = await Promise.all([
    getClinicConfigurationSnapshot(params.orgId),
    ensureOrgStarterRules(params.orgId),
  ]);

  const triggered = evaluateRules(orgRules, {
    event: 'delay_reported',
    delayMinutes: params.delayMin,
  });

  const shouldNotify =
    config.automationSettings.notifyOnDelay &&
    (params.delayMin >= config.automationSettings.delayThresholdMin ||
      triggered.some((t) => t.actionType === 'notify_affected_contacts'));

  let notifiedCount = 0;
  if (shouldNotify) {
    const affected = await db.query(
      `SELECT a.id, a.start_at, a.contact_id, c.name, c.phone
       FROM appointments a
       JOIN contacts c ON c.id = a.contact_id
       WHERE a.org_id = $1 AND a.provider_id = $2 AND a.branch_id = $3
         AND a.session_date = $4 AND a.status IN ('booked', 'arrived', 'waiting')`,
      [params.orgId, params.providerId, params.branchId, params.dateKey]
    );

    const provider = config.providers.find((p) => p.id === params.providerId);
    const providerAr = provider?.displayNameAr || 'الطبيب';

    for (const row of affected) {
      const shiftedIso = new Date(
        new Date(row.start_at as string).getTime() + params.delayMin * 60_000
      ).toISOString();
      const newTimeAr = formatCairoTime(shiftedIso, 'ar');
      await dispatchContactNotification({
        orgId: params.orgId,
        appointmentId: row.id as string,
        contactId: row.contact_id as string,
        phone: row.phone as string,
        messageText: `تنبيه من ${config.organization.name}: ${providerAr} سيتأخر حوالي ${params.delayMin} دقيقة. وقتك المتوقع الجديد هو ${newTimeAr}. نعتذر عن التأخير.`,
        reason: 'doctor_delay',
      });
      notifiedCount++;
    }
  }

  return { delayMin: params.delayMin, notifiedCount };
}

/**
 * Scenario #6: Cancel whole day ALWAYS creates a pending_actions approval item first
 * with affected appointment count and proposed alternative days.
 */
export async function requestCancelDay(params: {
  orgId: string;
  branchId: string;
  providerId: string;
  dateKey: string;
  reason?: string;
  requestedBy: string;
}): Promise<PendingActionRecord> {
  const db = runner();
  const affectedRows = await db.query(
    `SELECT a.id FROM appointments a
     WHERE a.org_id = $1 AND a.provider_id = $2 AND a.branch_id = $3
       AND a.session_date = $4 AND a.status IN ('booked', 'arrived', 'waiting')`,
    [params.orgId, params.providerId, params.branchId, params.dateKey]
  );

  // Find next 3 alternative open slots across upcoming days
  const nextDay = addDaysToDateKey(params.dateKey, 1);
  const avail = await findAvailability({
    orgId: params.orgId,
    providerId: params.providerId,
    branchId: params.branchId,
    dateKey: nextDay,
  });
  const alternatives = (avail.options.length > 0 ? avail.options : avail.alternatives).slice(0, 3);
  const affectedCount = affectedRows.length;

  const id = makeId('pnd');
  const summaryAr = `طلب إلغاء يوم ${params.dateKey} (${affectedCount} حجز متأثر) وإرسال بدائل للمرضى`;
  const summaryEn = `Cancel day ${params.dateKey} (${affectedCount} affected bookings) & offer reschedules`;

  const payload = {
    branchId: params.branchId,
    providerId: params.providerId,
    dateKey: params.dateKey,
    reason: params.reason || 'Doctor unavailable',
    affectedCount,
    alternatives: alternatives.map((a) => ({ dateKey: a.dateKey, startAt: a.startAt })),
  };

  await db.query(
    `INSERT INTO pending_actions (id, org_id, action_type, status, summary_ar, summary_en, payload, requested_by)
     VALUES ($1, $2, 'cancel_day', 'pending', $3, $4, $5::jsonb, $6)`,
    [id, params.orgId, summaryAr, summaryEn, JSON.stringify(payload), params.requestedBy]
  );

  return {
    id,
    orgId: params.orgId,
    actionType: 'cancel_day',
    status: 'pending',
    summaryAr,
    summaryEn,
    payload,
    requestedBy: params.requestedBy,
    decidedBy: null,
    createdAt: new Date().toISOString(),
  };
}

export async function createBookingApprovalAction(params: {
  orgId: string;
  appointmentId: string;
  contactName: string;
  dateKey: string;
  startAt: string;
  requestedBy: string;
}): Promise<void> {
  const timeAr = formatCairoTime(params.startAt, 'ar');
  const timeEn = formatCairoTime(params.startAt, 'en');
  await runner().query(
    `INSERT INTO pending_actions (id, org_id, action_type, status, summary_ar, summary_en, payload, requested_by)
     VALUES ($1, $2, 'approve_booking', 'pending', $3, $4, $5::jsonb, $6)`,
    [
      makeId('pnd'),
      params.orgId,
      `موافقة على حجز ${params.contactName} يوم ${params.dateKey} الساعة ${timeAr}`,
      `Approve booking for ${params.contactName} on ${params.dateKey} at ${timeEn}`,
      JSON.stringify({
        appointmentId: params.appointmentId,
        contactName: params.contactName,
        dateKey: params.dateKey,
        startAt: params.startAt,
      }),
      params.requestedBy,
    ]
  );
}

export async function decidePendingAction(params: {
  orgId: string;
  pendingActionId: string;
  decision: 'approved' | 'rejected';
  actor: string;
}): Promise<{ ok: boolean; notifiedCount: number }> {
  const db = runner();
  const rows = await db.query(
    `SELECT * FROM pending_actions WHERE id = $1 AND org_id = $2 AND status = 'pending' LIMIT 1`,
    [params.pendingActionId, params.orgId]
  );
  const item = rows[0];
  if (!item) return { ok: false, notifiedCount: 0 };

  await db.query(
    `UPDATE pending_actions SET status = $3, decided_by = $4, decided_at = NOW() WHERE id = $1 AND org_id = $2`,
    [params.pendingActionId, params.orgId, params.decision, params.actor]
  );

  const payload = (item.payload as Record<string, unknown>) || {};
  let notifiedCount = 0;

  if (item.action_type === 'approve_booking') {
    const appointmentId = payload.appointmentId as string | undefined;
    if (appointmentId) {
      if (params.decision === 'approved') {
        await db.query(
          `UPDATE appointments SET confirmation_state = 'confirmed', updated_at = NOW() WHERE id = $1 AND org_id = $2`,
          [appointmentId, params.orgId]
        );
        await db.query(
          `INSERT INTO appointment_events (id, org_id, appointment_id, event_type, actor, reason)
           VALUES ($1, $2, $3, 'approved', $4, 'staff_approved_pending_action')`,
          [makeId('evt'), params.orgId, appointmentId, params.actor]
        );
      } else {
        await db.query(
          `UPDATE appointments SET status = 'cancelled', updated_at = NOW() WHERE id = $1 AND org_id = $2`,
          [appointmentId, params.orgId]
        );
        await db.query(
          `INSERT INTO appointment_events (id, org_id, appointment_id, event_type, to_status, actor, reason)
           VALUES ($1, $2, $3, 'rejected', 'cancelled', $4, 'staff_rejected_pending_action')`,
          [makeId('evt'), params.orgId, appointmentId, params.actor]
        );
      }
    }
  } else if (item.action_type === 'cancel_day' && params.decision === 'approved') {
    const branchId = payload.branchId as string;
    const providerId = payload.providerId as string;
    const dateKey = payload.dateKey as string;
    const reason = (payload.reason as string) || 'Session cancelled';
    const alternatives = (payload.alternatives as Array<{ dateKey: string; startAt: string }>) || [];

    // 1. Mark day_session cancelled + add schedule_exception off
    await db.query(
      `INSERT INTO day_sessions (id, org_id, provider_id, branch_id, session_date, state, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'cancelled', NOW())
       ON CONFLICT (provider_id, branch_id, session_date)
       DO UPDATE SET state = 'cancelled', updated_at = NOW()`,
      [makeId('ds'), params.orgId, providerId, branchId, dateKey]
    );

    await db.query(
      `INSERT INTO schedule_exceptions (id, org_id, provider_id, branch_id, starts_at, ends_at, exception_type, reason)
       VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, 'off', $7)`,
      [
        makeId('exc'),
        params.orgId,
        providerId,
        branchId,
        cairoLocalToUtc(dateKey, '00:00').toISOString(),
        cairoLocalToUtc(dateKey, '23:59').toISOString(),
        reason,
      ]
    );

    // 2. Cancel affected appointments and bulk-offer alternative dates
    const affected = await db.query(
      `SELECT a.id, a.contact_id, c.phone
       FROM appointments a
       JOIN contacts c ON c.id = a.contact_id
       WHERE a.org_id = $1 AND a.provider_id = $2 AND a.branch_id = $3
         AND a.session_date = $4 AND a.status IN ('booked', 'arrived', 'waiting')`,
      [params.orgId, providerId, branchId, dateKey]
    );

    const altText =
      alternatives.length > 0
        ? ` أقرب بدائل متاحة: ${alternatives.map((a) => `${a.dateKey} (${formatCairoTime(a.startAt, 'ar')})`).join('، ')}.`
        : '';

    for (const row of affected) {
      await db.query(
        `UPDATE appointments SET status = 'cancelled', updated_at = NOW() WHERE id = $1`,
        [row.id]
      );
      await db.query(
        `INSERT INTO appointment_events (id, org_id, appointment_id, event_type, from_status, to_status, actor, reason)
         VALUES ($1, $2, $3, 'day_cancelled', 'booked', 'cancelled', $4, $5)`,
        [makeId('evt'), params.orgId, row.id, params.actor, reason]
      );
      await dispatchContactNotification({
        orgId: params.orgId,
        appointmentId: row.id as string,
        contactId: row.contact_id as string,
        phone: row.phone as string,
        messageText: `نعتذر عن إلغاء عيادة يوم ${dateKey}.${altText} ابعتلنا ردك عشان نأكدلك الميعاد البديل.`,
        reason: 'day_cancelled_reschedule_offer',
      });
      notifiedCount++;
    }
  }

  return { ok: true, notifiedCount };
}

export async function undoAppointmentEvent(params: {
  orgId: string;
  eventId: string;
  actor: string;
}): Promise<{ ok: boolean; error?: string }> {
  const db = runner();
  const rows = await db.query(
    `SELECT id, appointment_id, event_type, from_status, to_status, created_at
     FROM appointment_events
     WHERE id = $1 AND org_id = $2 LIMIT 1`,
    [params.eventId, params.orgId]
  );
  const evt = rows[0];
  if (!evt) return { ok: false, error: 'EVENT_NOT_FOUND' };

  if (!isWithinUndoWindow(evt.created_at as string, new Date(), DEFAULT_UNDO_WINDOW_MINUTES)) {
    return { ok: false, error: 'UNDO_WINDOW_EXPIRED' };
  }

  const apptId = evt.appointment_id as string;
  const eventType = evt.event_type as string;
  const fromStatus = evt.from_status as string | null;

  if (eventType === 'created') {
    await db.query(
      `UPDATE appointments SET status = 'cancelled', updated_at = NOW() WHERE id = $1 AND org_id = $2`,
      [apptId, params.orgId]
    );
  } else if (fromStatus) {
    await db.query(
      `UPDATE appointments SET status = $3, updated_at = NOW() WHERE id = $1 AND org_id = $2`,
      [apptId, params.orgId, fromStatus]
    );
  } else {
    return { ok: false, error: 'NOT_REVERSIBLE' };
  }

  await db.query(
    `INSERT INTO appointment_events (id, org_id, appointment_id, event_type, from_status, to_status, actor, reason)
     VALUES ($1, $2, $3, 'undone', $4, $5, $6, $7)`,
    [
      makeId('evt'),
      params.orgId,
      apptId,
      evt.to_status ?? null,
      eventType === 'created' ? 'cancelled' : fromStatus,
      params.actor,
      `undo:${params.eventId}`,
    ]
  );

  return { ok: true };
}

export async function getAutomationBoardSnapshot(orgId: string): Promise<{
  rules: ClinicRule[];
  pendingActions: PendingActionRecord[];
  recentEvents: UndoableEventRecord[];
}> {
  const db = runner();
  const [orgRules, pendingRows, eventRows] = await Promise.all([
    ensureOrgStarterRules(orgId),
    db.query(
      `SELECT id, org_id, action_type, status, summary_ar, summary_en, payload, requested_by, decided_by, created_at
       FROM pending_actions
       WHERE org_id = $1 AND status = 'pending'
       ORDER BY created_at DESC LIMIT 20`,
      [orgId]
    ),
    db.query(
      `SELECT e.id, e.appointment_id, e.event_type, e.from_status, e.to_status, e.actor, e.created_at,
              c.name AS contact_name
       FROM appointment_events e
       LEFT JOIN appointments a ON a.id = e.appointment_id
       LEFT JOIN contacts c ON c.id = a.contact_id
       WHERE e.org_id = $1 AND e.event_type != 'undone'
       ORDER BY e.created_at DESC LIMIT 10`,
      [orgId]
    ),
  ]);

  const now = new Date();
  return {
    rules: orgRules,
    pendingActions: pendingRows.map((p) => ({
      id: p.id as string,
      orgId: p.org_id as string,
      actionType: p.action_type as PendingActionRecord['actionType'],
      status: p.status as PendingActionRecord['status'],
      summaryAr: p.summary_ar as string,
      summaryEn: p.summary_en as string,
      payload: (p.payload as Record<string, unknown>) || {},
      requestedBy: p.requested_by as string,
      decidedBy: (p.decided_by as string | null) ?? null,
      createdAt: new Date(p.created_at as string).toISOString(),
    })),
    recentEvents: eventRows.map((e) => {
      const createdAt = new Date(e.created_at as string).toISOString();
      return {
        id: e.id as string,
        appointmentId: e.appointment_id as string,
        eventType: e.event_type as string,
        fromStatus: (e.from_status as string | null) ?? null,
        toStatus: (e.to_status as string | null) ?? null,
        actor: e.actor as string,
        contactName: (e.contact_name as string | null) ?? null,
        createdAt,
        canUndo:
          isWithinUndoWindow(createdAt, now, DEFAULT_UNDO_WINDOW_MINUTES) &&
          (e.event_type === 'created' || Boolean(e.from_status)),
      };
    }),
  };
}

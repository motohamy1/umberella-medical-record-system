import crypto from 'node:crypto';
import { requireDb } from '@/data/db';
import { withDbRetry } from '@/lib/resilience/dbRetry';
import { BookingRulesSchema, type BookingMode, type BookingRules } from '@/modules/config/schemas';
import { addDaysToDateKey, getCairoDateKey, weekdayOfDateKey } from '@/lib/timezone';
import { sendPatientChannelMessage, sendStaffWhatsAppMessage } from '@/modules/channels/dispatcher';
import {
  estimateDurationMin,
  evaluateBooking,
  generateAvailability,
  pickAlternatives,
  suggestFollowupVisitTypeId,
} from './engine';
import { normalizeEgyptPhone } from './phone';
import { canTransition, isActiveStatus } from './transitions';
import type {
  AppointmentSource,
  AppointmentStatus,
  AvailabilityOption,
  BookingOutcome,
  BookingReason,
  BusyAppointment,
  ExceptionWindow,
  SchedulingContext,
  WorkingBlock,
} from './types';

type Row = Record<string, unknown>;

interface SqlRunner {
  query: (text: string, params?: unknown[]) => Promise<Row[]>;
}

function runner(): SqlRunner {
  const base = requireDb() as unknown as SqlRunner;
  return {
    query: (text, params) => withDbRetry(() => base.query(text, params)),
  };
}

export function buildIdempotentAppointmentId(orgId: string, clientRequestId: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${orgId}:${clientRequestId.trim()}`)
    .digest('hex')
    .slice(0, 24);
  return `apt-req-${digest}`;
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

function iso(value: unknown): string {
  return new Date(value as string).toISOString();
}

const ALTERNATIVE_SCAN_DAYS = 14;

export interface SerializedOption {
  blockId: string;
  mode: BookingMode;
  startAt: string;
  endAt: string;
  remaining: number;
  dateKey: string;
}

export interface AvailabilityQuery {
  orgId: string;
  providerId: string;
  branchId: string;
  dateKey: string;
  visitTypeId?: string | null;
  contactId?: string | null;
  isUrgent?: boolean;
  now?: Date;
}

export interface AvailabilityResponse {
  dateKey: string;
  durationMin: number;
  options: SerializedOption[];
  blockedReason: BookingReason | null;
  alternatives: SerializedOption[];
}

interface SchedulingData {
  blocks: WorkingBlock[];
  exceptions: ExceptionWindow[];
  busy: BusyAppointment[];
  rules: BookingRules;
  visitTypes: Array<{ id: string; durationMin: number; requiresPriorVisit: boolean; providerId: string | null }>;
}

function serialize(option: AvailabilityOption, dateKey: string): SerializedOption {
  return {
    blockId: option.blockId,
    mode: option.mode,
    startAt: option.startAt.toISOString(),
    endAt: option.endAt.toISOString(),
    remaining: option.remaining,
    dateKey,
  };
}

async function loadSchedulingData(
  orgId: string,
  providerId: string,
  branchId: string,
  fromKey: string,
  toKey: string
): Promise<SchedulingData> {
  const db = runner();
  const [blockRows, exceptionRows, busyRows, ruleRows, vtRows] = await Promise.all([
    db.query(
      `SELECT id, provider_id, branch_id, weekday, start_time, end_time, booking_mode, capacity
       FROM working_hours
       WHERE org_id = $1 AND provider_id = $2 AND branch_id = $3 AND is_active = TRUE`,
      [orgId, providerId, branchId]
    ),
    db.query(
      `SELECT provider_id, branch_id, starts_at, ends_at, exception_type
       FROM schedule_exceptions
       WHERE org_id = $1 AND ends_at >= $2::timestamptz - INTERVAL '1 day' AND starts_at <= $3::timestamptz + INTERVAL '2 days'`,
      [orgId, `${fromKey}T00:00:00Z`, `${toKey}T00:00:00Z`]
    ),
    db.query(
      `SELECT provider_id, branch_id, start_at, end_at, status, booking_mode, contact_id, is_urgent
       FROM appointments
       WHERE org_id = $1 AND provider_id = $2 AND session_date >= $3 AND session_date <= $4
         AND start_at IS NOT NULL`,
      [orgId, providerId, fromKey, toKey]
    ),
    db.query(
      `SELECT scope_type, scope_id, rules FROM booking_rules WHERE org_id = $1`,
      [orgId]
    ),
    db.query(
      `SELECT id, duration_min, requires_prior_visit, provider_id
       FROM visit_types WHERE org_id = $1 AND is_active = TRUE ORDER BY created_at ASC`,
      [orgId]
    ),
  ]);

  const merged: Record<string, unknown> = {};
  const byScope = (type: string, id: string) =>
    ruleRows.find((r) => r.scope_type === type && r.scope_id === id);
  for (const scope of [byScope('org', orgId), byScope('provider', providerId), byScope('branch', branchId)]) {
    if (scope) Object.assign(merged, scope.rules as Record<string, unknown>);
  }

  return {
    blocks: blockRows.map((r) => ({
      id: r.id as string,
      providerId: r.provider_id as string,
      branchId: r.branch_id as string,
      weekday: Number(r.weekday),
      startTime: r.start_time as string,
      endTime: r.end_time as string,
      bookingMode: r.booking_mode as BookingMode,
      capacity: r.capacity === null ? null : Number(r.capacity),
    })),
    exceptions: exceptionRows.map((r) => ({
      providerId: (r.provider_id as string | null) ?? null,
      branchId: (r.branch_id as string | null) ?? null,
      startsAt: new Date(r.starts_at as string),
      endsAt: new Date(r.ends_at as string),
      type: r.exception_type as ExceptionWindow['type'],
    })),
    busy: busyRows.map((r) => ({
      providerId: r.provider_id as string,
      branchId: r.branch_id as string,
      startAt: new Date(r.start_at as string),
      endAt: new Date(r.end_at as string),
      status: r.status as AppointmentStatus,
      bookingMode: r.booking_mode as BookingMode,
      contactId: (r.contact_id as string | null) ?? null,
      isUrgent: Boolean(r.is_urgent),
    })),
    rules: BookingRulesSchema.parse(merged),
    visitTypes: vtRows.map((r) => ({
      id: r.id as string,
      durationMin: Number(r.duration_min),
      requiresPriorVisit: Boolean(r.requires_prior_visit),
      providerId: (r.provider_id as string | null) ?? null,
    })),
  };
}

function buildContext(
  data: SchedulingData,
  q: { providerId: string; branchId: string; dateKey: string; durationMin: number; isUrgent: boolean; contactId: string | null; now: Date }
): SchedulingContext {
  const weekday = weekdayOfDateKey(q.dateKey);
  return {
    dateKey: q.dateKey,
    todayKey: getCairoDateKey(q.now),
    now: q.now,
    providerId: q.providerId,
    branchId: q.branchId,
    durationMin: q.durationMin,
    rules: data.rules,
    isUrgent: q.isUrgent,
    contactId: q.contactId,
    blocks: data.blocks.filter((b) => b.weekday === weekday),
    exceptions: data.exceptions,
    busy: data.busy.filter((b) => getCairoDateKey(b.startAt) === q.dateKey),
  };
}

function pickDuration(data: SchedulingData, visitTypeId: string | null | undefined, providerId: string): number {
  const vt = data.visitTypes.find((v) => v.id === visitTypeId);
  if (vt) return vt.durationMin;
  const fallback = data.visitTypes.find((v) => v.providerId === providerId || v.providerId === null);
  return fallback?.durationMin ?? 15;
}

function collectAlternatives(
  data: SchedulingData,
  q: Parameters<typeof buildContext>[1],
  afterMs: number
): SerializedOption[] {
  const found: SerializedOption[] = [];
  for (let i = 0; i <= ALTERNATIVE_SCAN_DAYS && found.length < 3; i++) {
    const dateKey = addDaysToDateKey(q.dateKey, i);
    const ctx = buildContext(data, { ...q, dateKey });
    const result = generateAvailability(ctx);
    const picks = pickAlternatives(result.options, i === 0 ? afterMs : 0, 3 - found.length);
    for (const p of picks) found.push(serialize(p, dateKey));
  }
  return found;
}

export async function findAvailability(query: AvailabilityQuery): Promise<AvailabilityResponse> {
  const now = query.now ?? new Date();
  const toKey = addDaysToDateKey(query.dateKey, ALTERNATIVE_SCAN_DAYS);
  const data = await loadSchedulingData(query.orgId, query.providerId, query.branchId, query.dateKey, toKey);
  const durationMin = pickDuration(data, query.visitTypeId, query.providerId);
  const base = {
    providerId: query.providerId,
    branchId: query.branchId,
    dateKey: query.dateKey,
    durationMin,
    isUrgent: Boolean(query.isUrgent),
    contactId: query.contactId ?? null,
    now,
  };
  const ctx = buildContext(data, base);
  const result = generateAvailability(ctx);
  const alternatives = result.options.length === 0 ? collectAlternatives(data, base, 0) : [];
  return {
    dateKey: query.dateKey,
    durationMin,
    options: result.options.map((o) => serialize(o, query.dateKey)),
    blockedReason: result.blockedReason,
    alternatives,
  };
}

export interface BookAppointmentInput {
  orgId: string;
  branchId: string;
  providerId: string;
  visitTypeId?: string | null;
  startAt: string;
  contactName: string;
  contactPhone: string;
  isUrgent?: boolean;
  source?: AppointmentSource;
  actor: string;
  notes?: string;
  override?: boolean;
  sessionDateKey?: string;
  dependentName?: string | null;
  dependentRelation?: string | null;
  chiefComplaint?: string | null;
  clientRequestId?: string;
}

export interface BookAppointmentResult {
  outcome: BookingOutcome;
  created: boolean;
  needsOverride: boolean;
  appointmentId: string | null;
  queueNumber: number | null;
  reasons: BookingReason[];
  alternatives: SerializedOption[];
}

async function upsertContact(
  orgId: string,
  phone: string,
  name: string
): Promise<{ id: string; patientId: string | null }> {
  const rows = await runner().query(
    `INSERT INTO contacts (id, org_id, phone, name)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (org_id, phone)
     DO UPDATE SET name = CASE WHEN contacts.name = '' THEN EXCLUDED.name ELSE contacts.name END
     RETURNING id, patient_id`,
    [makeId('ct'), orgId, phone, name]
  );
  return {
    id: rows[0].id as string,
    patientId: (rows[0].patient_id as string | null) ?? null,
  };
}

async function resolveVisitTypeId(
  data: SchedulingData,
  params: { orgId: string; providerId: string; contactId: string; requested: string | null | undefined; now: Date }
): Promise<string | null> {
  if (params.requested) return params.requested;
  const eligible = data.visitTypes.filter((v) => v.providerId === null || v.providerId === params.providerId);
  const defaultType = eligible.find((v) => !v.requiresPriorVisit) ?? eligible[0] ?? null;
  const followupType = eligible.find((v) => v.requiresPriorVisit) ?? null;
  const last = await runner().query(
    `SELECT MAX(actual_end) AS last_done FROM appointments
     WHERE org_id = $1 AND provider_id = $2 AND contact_id = $3 AND status = 'completed'`,
    [params.orgId, params.providerId, params.contactId]
  );
  const lastDone = last[0]?.last_done ? new Date(last[0].last_done as string) : null;
  return suggestFollowupVisitTypeId({
    lastCompletedAt: lastDone,
    now: params.now,
    followupWindowDays: data.rules.followup_free_within_days,
    followupVisitTypeId: followupType?.id ?? null,
    defaultVisitTypeId: defaultType?.id ?? null,
  });
}

export async function bookAppointment(input: BookAppointmentInput): Promise<BookAppointmentResult> {
  const phone = normalizeEgyptPhone(input.contactPhone);
  if (!phone) throw new Error('INVALID_PHONE');
  if (!input.contactName.trim()) throw new Error('INVALID_NAME');

  const idempotentId = input.clientRequestId
    ? buildIdempotentAppointmentId(input.orgId, input.clientRequestId)
    : null;
  if (idempotentId) {
    const existingRows = await runner().query(
      `SELECT id, queue_number, confirmation_state FROM appointments WHERE id = $1 AND org_id = $2 LIMIT 1`,
      [idempotentId, input.orgId]
    );
    if (existingRows.length > 0) {
      const existing = existingRows[0];
      return {
        outcome: existing.confirmation_state === 'pending_approval' ? 'pending_approval' : 'confirmed',
        created: true,
        needsOverride: false,
        appointmentId: existing.id as string,
        queueNumber: existing.queue_number === null ? null : Number(existing.queue_number),
        reasons: [],
        alternatives: [],
      };
    }
  }

  const now = new Date();
  const startMs = new Date(input.startAt).getTime();
  if (Number.isNaN(startMs)) throw new Error('INVALID_START');
  const dateKey = getCairoDateKey(new Date(startMs));
  const toKey = addDaysToDateKey(dateKey, ALTERNATIVE_SCAN_DAYS);

  const data = await loadSchedulingData(input.orgId, input.providerId, input.branchId, dateKey, toKey);
  const contact = await upsertContact(input.orgId, phone, input.contactName.trim());
  const contactId = contact.id;
  const linkedPatientId = input.dependentName ? null : contact.patientId;
  const visitTypeId = await resolveVisitTypeId(data, {
    orgId: input.orgId,
    providerId: input.providerId,
    contactId,
    requested: input.visitTypeId,
    now,
  });
  const durationMin = pickDuration(data, visitTypeId, input.providerId);
  const base = {
    providerId: input.providerId,
    branchId: input.branchId,
    dateKey,
    durationMin,
    isUrgent: Boolean(input.isUrgent),
    contactId,
    now,
  };
  let effectiveDateKey = input.sessionDateKey || dateKey;
  let activeData = data;
  let activeBase = { ...base, dateKey: effectiveDateKey };
  let evaluation = evaluateBooking(buildContext(activeData, activeBase), startMs);

  // If booking is post-midnight (00:00..05:59 Cairo) and no morning window opened yet,
  // check the previous evening's overnight shift (e.g., 3:00 PM -> 2:00 AM next day).
  if (evaluation.outcome === 'rejected' && !input.sessionDateKey) {
    const cairoHour =
      Number(
        new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Africa/Cairo',
          hour: '2-digit',
          hour12: false,
        }).format(new Date(startMs))
      ) % 24;
    if (cairoHour < 6) {
      const prevDateKey = addDaysToDateKey(dateKey, -1);
      const prevData = await loadSchedulingData(
        input.orgId,
        input.providerId,
        input.branchId,
        prevDateKey,
        toKey
      );
      const prevBase = { ...base, dateKey: prevDateKey };
      const prevEval = evaluateBooking(buildContext(prevData, prevBase), startMs);
      if (prevEval.outcome !== 'rejected') {
        effectiveDateKey = prevDateKey;
        activeData = prevData;
        activeBase = prevBase;
        evaluation = prevEval;
      }
    }
  }

  const source = input.source ?? 'secretary';

  const reject = async (reasons: BookingReason[], refresh = false): Promise<BookAppointmentResult> => {
    const src = refresh
      ? await loadSchedulingData(input.orgId, input.providerId, input.branchId, effectiveDateKey, toKey)
      : activeData;
    return {
      outcome: 'rejected',
      created: false,
      needsOverride: false,
      appointmentId: null,
      queueNumber: null,
      reasons,
      alternatives: collectAlternatives(src, activeBase, startMs),
    };
  };

  const directStaffOverride =
    (evaluation.outcome === 'rejected' || !evaluation.option) &&
    source === 'secretary' &&
    Boolean(input.override);

  if ((evaluation.outcome === 'rejected' || !evaluation.option) && !directStaffOverride) {
    return reject(evaluation.reasons);
  }

  const staffOverride =
    directStaffOverride ||
    (evaluation.outcome === 'pending_approval' && source === 'secretary' && Boolean(input.override));
  if (
    !directStaffOverride &&
    evaluation.outcome === 'pending_approval' &&
    source === 'secretary' &&
    !input.override
  ) {
    return {
      outcome: 'pending_approval',
      created: false,
      needsOverride: true,
      appointmentId: null,
      queueNumber: null,
      reasons: evaluation.reasons,
      alternatives: collectAlternatives(activeData, activeBase, startMs),
    };
  }

  const confirmation =
    !directStaffOverride && evaluation.outcome === 'pending_approval' && !staffOverride
      ? 'pending_approval'
      : 'confirmed';
  const option: AvailabilityOption =
    directStaffOverride || !evaluation.option
      ? {
          blockId: 'staff-direct',
          mode: 'slots',
          startAt: new Date(startMs),
          endAt: new Date(startMs + durationMin * 60000),
          remaining: 1,
        }
      : evaluation.option;
  const isQueue = option.mode === 'queue';
  const limit = activeBase.isUrgent
    ? activeData.rules.daily_capacity
    : Math.max(0, activeData.rules.daily_capacity - activeData.rules.urgent_reserved);
  const enforceCapacity = !staffOverride && !activeData.rules.allow_overbook;
  const id = idempotentId ?? makeId('apt');

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const rows = await runner().query(
        `INSERT INTO appointments (
           id, org_id, branch_id, provider_id, visit_type_id, contact_id, patient_id, booking_mode, session_date,
           start_at, end_at, duration_min, queue_number, is_urgent, source, created_by_actor,
           confirmation_state, notes, dependent_name, dependent_relation, chief_complaint, status
         )
         SELECT $1, $2, $3, $4, $5, $6, $20, $7, $8, $9::timestamptz, $10::timestamptz, $11::int,
                CASE WHEN $12::boolean THEN (
                  SELECT COALESCE(MAX(queue_number), 0) + 1 FROM appointments
                  WHERE provider_id = $4 AND branch_id = $3 AND session_date = $8
                ) ELSE NULL END,
                $13::boolean, $14, $15, $16, $17, $21, $22, $23, 'booked'
         WHERE NOT $18::boolean OR (
           SELECT COUNT(*) FROM appointments
           WHERE provider_id = $4 AND session_date = $8 AND status NOT IN ('cancelled', 'no_show')
         ) < $19::int
         RETURNING id, queue_number`,
        [
          id,
          input.orgId,
          input.branchId,
          input.providerId,
          visitTypeId,
          contactId,
          option.mode,
          effectiveDateKey,
          option.startAt.toISOString(),
          new Date(option.startAt.getTime() + durationMin * 60000).toISOString(),
          durationMin,
          isQueue,
          activeBase.isUrgent,
          source,
          input.actor,
          confirmation,
          input.notes ?? null,
          enforceCapacity,
          limit,
          linkedPatientId,
          input.dependentName ?? null,
          input.dependentRelation ?? null,
          input.chiefComplaint ?? null,
        ]
      );

      if (rows.length === 0) {
        return {
          outcome: 'pending_approval',
          created: false,
          needsOverride: source === 'secretary',
          appointmentId: null,
          queueNumber: null,
          reasons: ['over_capacity'],
          alternatives: collectAlternatives(activeData, activeBase, startMs),
        };
      }

      await runner().query(
        `INSERT INTO appointment_events (id, org_id, appointment_id, event_type, to_status, actor, reason, payload)
         VALUES ($1, $2, $3, 'created', 'booked', $4, $5, $6::jsonb)`,
        [
          makeId('evt'),
          input.orgId,
          id,
          input.actor,
          directStaffOverride
            ? 'override:staff_direct'
            : staffOverride
              ? `override:${evaluation.reasons.join(',')}`
              : null,
          JSON.stringify({ source, mode: option.mode, confirmation, reasons: evaluation.reasons }),
        ]
      );

      return {
        outcome: confirmation === 'confirmed' ? 'confirmed' : 'pending_approval',
        created: true,
        needsOverride: false,
        appointmentId: id,
        queueNumber: rows[0].queue_number === null ? null : Number(rows[0].queue_number),
        reasons: evaluation.reasons,
        alternatives: [],
      };
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === '23P01') return reject(['slot_taken'], true);
      if (code === '23505') {
        if (idempotentId) {
          const existingRows = await runner().query(
            `SELECT id, queue_number, confirmation_state FROM appointments WHERE id = $1 AND org_id = $2 LIMIT 1`,
            [idempotentId, input.orgId]
          );
          if (existingRows.length > 0) {
            const existing = existingRows[0];
            return {
              outcome: existing.confirmation_state === 'pending_approval' ? 'pending_approval' : 'confirmed',
              created: true,
              needsOverride: false,
              appointmentId: existing.id as string,
              queueNumber: existing.queue_number === null ? null : Number(existing.queue_number),
              reasons: [],
              alternatives: [],
            };
          }
        }
        if (isQueue) continue;
      }
      throw err;
    }
  }
  return reject(['slot_taken'], true);
}

export interface BoardAppointment {
  id: string;
  providerId: string;
  branchId: string;
  visitTypeId: string | null;
  visitTypeNameAr: string | null;
  visitTypeNameEn: string | null;
  visitTypeColor: string | null;
  visitTypePriceEgp: number | null;
  contactId: string | null;
  patientId: string | null;
  contactName: string;
  contactPhone: string;
  dependentName: string | null;
  dependentRelation: string | null;
  chiefComplaint: string | null;
  bookingMode: BookingMode;
  startAt: string;
  endAt: string;
  expectedStartAt: string;
  expectedDurationMin: number;
  durationMin?: number;
  queueNumber: number | null;
  status: AppointmentStatus;
  confirmationState: 'confirmed' | 'pending_approval';
  isUrgent: boolean;
  source: string;
  notes: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  patientConfirmedAt: string | null;
  reminder24hSentAt: string | null;
  reminder2hSentAt: string | null;
  twoAheadNotifiedAt: string | null;
  nextTurnNotifiedAt: string | null;
}

export interface BoardSession {
  providerId: string;
  delayMin: number;
  state: string;
}

export interface BoardBreak {
  id: string;
  providerId: string | null;
  branchId: string | null;
  startAt: string;
  endAt: string;
  durationMin: number;
  label: string;
}

export interface DayBoardSnapshot {
  dateKey: string;
  generatedAt: string;
  appointments: BoardAppointment[];
  breaks?: BoardBreak[];
  sessions: BoardSession[];
}

export async function getDayBoard(params: {
  orgId: string;
  branchId: string;
  dateKey: string;
  providerId?: string | null;
}): Promise<DayBoardSnapshot> {
  const db = runner();
  const providerFilter = params.providerId ? 'AND a.provider_id = $4' : '';
  const args: unknown[] = [params.orgId, params.branchId, params.dateKey];
  if (params.providerId) args.push(params.providerId);

  const dayStartIso = `${params.dateKey}T06:00:00+02:00`;
  const dayEndIso = `${addDaysToDateKey(params.dateKey, 1)}T06:00:00+02:00`;
  const breakArgs: unknown[] = [params.orgId, params.branchId, dayStartIso, dayEndIso];
  const breakProviderClause = params.providerId ? 'AND (provider_id IS NULL OR provider_id = $5)' : '';
  if (params.providerId) breakArgs.push(params.providerId);

  const [rows, sessionRows, durationRows, breakRows] = await Promise.all([
    db.query(
      `SELECT a.id, a.provider_id, a.branch_id, a.visit_type_id, a.contact_id,
              COALESCE(a.patient_id, c.patient_id) AS resolved_patient_id,
              a.booking_mode, a.start_at, a.end_at,
              a.duration_min, a.queue_number, a.status, a.confirmation_state, a.is_urgent, a.source, a.notes,
              a.actual_start, a.actual_end,
              a.dependent_name, a.dependent_relation, a.chief_complaint,
              a.patient_confirmed_at, a.reminder_24h_sent_at, a.reminder_2h_sent_at,
              a.two_ahead_notified_at, a.next_turn_notified_at,
              c.name AS contact_name, c.phone AS contact_phone,
              v.name_ar AS vt_ar, v.name_en AS vt_en, v.color AS vt_color, v.price_egp AS vt_price
       FROM appointments a
       LEFT JOIN contacts c ON c.id = a.contact_id
       LEFT JOIN visit_types v ON v.id = a.visit_type_id
       WHERE a.org_id = $1 AND a.branch_id = $2 AND a.session_date = $3 ${providerFilter}
       ORDER BY a.start_at ASC, a.queue_number ASC NULLS LAST`,
      args
    ),
    db.query(
      `SELECT provider_id, delay_min, state FROM day_sessions
       WHERE org_id = $1 AND branch_id = $2 AND session_date = $3`,
      [params.orgId, params.branchId, params.dateKey]
    ),
    db.query(
      `SELECT visit_type_id, ARRAY_AGG(m ORDER BY ended) AS mins FROM (
         SELECT visit_type_id,
                EXTRACT(EPOCH FROM (actual_end - actual_start))::float8 / 60 AS m,
                actual_end AS ended,
                ROW_NUMBER() OVER (PARTITION BY visit_type_id ORDER BY actual_end DESC) AS rn
         FROM appointments
         WHERE org_id = $1 AND status = 'completed' AND actual_start IS NOT NULL AND actual_end IS NOT NULL
       ) t WHERE rn <= 20 GROUP BY visit_type_id`,
      [params.orgId]
    ),
    db.query(
      `SELECT id, provider_id, branch_id, starts_at, ends_at, reason
       FROM schedule_exceptions
       WHERE org_id = $1
         AND exception_type = 'reduced_hours'
         AND (branch_id IS NULL OR branch_id = $2)
         AND ends_at > $3::timestamptz
         AND starts_at <= $4::timestamptz
         ${breakProviderClause}
       ORDER BY starts_at ASC`,
      breakArgs
    ),
  ]);

  const delayByProvider = new Map<string, number>();
  for (const s of sessionRows) delayByProvider.set(s.provider_id as string, Number(s.delay_min));
  const history = new Map<string, number[]>();
  for (const d of durationRows) history.set(d.visit_type_id as string, (d.mins as unknown[]).map(Number));

  const queueCursor = new Map<string, number>();
  const appointments: BoardAppointment[] = rows.map((r) => {
    const configured = Number(r.duration_min ?? 15);
    const expectedDurationMin = estimateDurationMin(configured, history.get(r.visit_type_id as string) ?? []);
    const delayMs = (delayByProvider.get(r.provider_id as string) ?? 0) * 60000;
    const status = r.status as AppointmentStatus;
    const startMs = new Date(r.start_at as string).getTime();
    let expectedMs = startMs + (isActiveStatus(status) && status !== 'completed' ? delayMs : 0);

    if (r.booking_mode === 'queue' && status !== 'completed' && isActiveStatus(status)) {
      const key = r.provider_id as string;
      const cursor = queueCursor.get(key) ?? startMs;
      expectedMs = Math.max(cursor, startMs) + delayMs;
      queueCursor.set(key, Math.max(cursor, startMs) + expectedDurationMin * 60000);
    }

    return {
      id: r.id as string,
      providerId: r.provider_id as string,
      branchId: r.branch_id as string,
      visitTypeId: (r.visit_type_id as string | null) ?? null,
      visitTypeNameAr: (r.vt_ar as string | null) ?? null,
      visitTypeNameEn: (r.vt_en as string | null) ?? null,
      visitTypeColor: (r.vt_color as string | null) ?? null,
      visitTypePriceEgp: r.vt_price === null || r.vt_price === undefined ? null : Number(r.vt_price),
      contactId: (r.contact_id as string | null) ?? null,
      patientId: (r.resolved_patient_id as string | null) ?? null,
      contactName: (r.contact_name as string | null) ?? '',
      contactPhone: (r.contact_phone as string | null) ?? '',
      dependentName: (r.dependent_name as string | null) ?? null,
      dependentRelation: (r.dependent_relation as string | null) ?? null,
      chiefComplaint: (r.chief_complaint as string | null) ?? null,
      bookingMode: r.booking_mode as BookingMode,
      startAt: iso(r.start_at),
      endAt: iso(r.end_at),
      expectedStartAt: new Date(expectedMs).toISOString(),
      expectedDurationMin,
      durationMin: configured,
      queueNumber: r.queue_number === null ? null : Number(r.queue_number),
      status,
      confirmationState: r.confirmation_state as 'confirmed' | 'pending_approval',
      isUrgent: Boolean(r.is_urgent),
      source: r.source as string,
      notes: (r.notes as string | null) ?? null,
      actualStart: r.actual_start ? iso(r.actual_start) : null,
      actualEnd: r.actual_end ? iso(r.actual_end) : null,
      patientConfirmedAt: r.patient_confirmed_at ? iso(r.patient_confirmed_at) : null,
      reminder24hSentAt: r.reminder_24h_sent_at ? iso(r.reminder_24h_sent_at) : null,
      reminder2hSentAt: r.reminder_2h_sent_at ? iso(r.reminder_2h_sent_at) : null,
      twoAheadNotifiedAt: r.two_ahead_notified_at ? iso(r.two_ahead_notified_at) : null,
      nextTurnNotifiedAt: r.next_turn_notified_at ? iso(r.next_turn_notified_at) : null,
    };
  });

  const breaks: BoardBreak[] = breakRows.map((b) => {
    const startAt = iso(b.starts_at);
    const endAt = iso(b.ends_at);
    const durationMin = Math.max(
      5,
      Math.round((new Date(endAt).getTime() - new Date(startAt).getTime()) / 60000) || 15
    );
    return {
      id: b.id as string,
      providerId: (b.provider_id as string | null) ?? null,
      branchId: (b.branch_id as string | null) ?? null,
      startAt,
      endAt,
      durationMin,
      label: (b.reason as string | null) || 'Break / استراحة',
    };
  });

  return {
    dateKey: params.dateKey,
    generatedAt: new Date().toISOString(),
    appointments,
    breaks,
    sessions: sessionRows.map((s) => ({
      providerId: s.provider_id as string,
      delayMin: Number(s.delay_min),
      state: s.state as string,
    })),
  };
}

export interface TransitionResult {
  ok: boolean;
  error?: 'NOT_FOUND' | 'INVALID_TRANSITION';
  from?: AppointmentStatus;
  to?: AppointmentStatus;
}

export async function notifyDynamicQueueTurn(params: {
  orgId: string;
  branchId: string;
  providerId: string;
  sessionDate: string;
}): Promise<void> {
  const db = runner();
  const settingsRows = await db.query(
    `SELECT queue_next_enabled, queue_two_ahead_enabled
     FROM automation_settings
     WHERE org_id = $1 LIMIT 1`,
    [params.orgId]
  );
  const queueNextEnabled = settingsRows[0] ? Boolean(settingsRows[0].queue_next_enabled ?? true) : true;
  const twoAheadEnabled = settingsRows[0] ? Boolean(settingsRows[0].queue_two_ahead_enabled ?? true) : true;
  if (!queueNextEnabled && !twoAheadEnabled) return;

  const upcoming = await db.query(
    `SELECT a.id, a.contact_id, a.next_turn_notified_at, a.two_ahead_notified_at,
            c.name AS contact_name, c.phone AS contact_phone
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     WHERE a.org_id = $1 AND a.branch_id = $2 AND a.provider_id = $3 AND a.session_date = $4
       AND a.status IN ('booked', 'arrived', 'waiting')
     ORDER BY a.start_at ASC, a.queue_number ASC NULLS LAST
     LIMIT 3`,
    [params.orgId, params.branchId, params.providerId, params.sessionDate]
  );

  const nextPatient = upcoming[0];
  if (nextPatient && queueNextEnabled && !nextPatient.next_turn_notified_at) {
    await sendPatientChannelMessage({
      orgId: params.orgId,
      contactId: nextPatient.contact_id as string,
      contactPhone: nextPatient.contact_phone as string,
      appointmentId: nextPatient.id as string,
      reason: 'queue_next_turn',
      text: `دورك الجاي يا ${nextPatient.contact_name}! المريض اللي قبلك دخل الكشف دلوقتي، جهّز نفسك للدخول.`,
    });
    await db.query(`UPDATE appointments SET next_turn_notified_at = NOW() WHERE id = $1 AND org_id = $2`, [
      nextPatient.id,
      params.orgId,
    ]);
  }

  const twoAhead = upcoming[1];
  if (twoAhead && twoAheadEnabled && !twoAhead.two_ahead_notified_at) {
    await sendPatientChannelMessage({
      orgId: params.orgId,
      contactId: twoAhead.contact_id as string,
      contactPhone: twoAhead.contact_phone as string,
      appointmentId: twoAhead.id as string,
      reason: 'queue_two_ahead',
      text: `باقي حالتين قبلك يا ${twoAhead.contact_name}، تقدر تتحرك للعيادة دلوقتي عشان توصل في دورك.`,
    });
    await db.query(`UPDATE appointments SET two_ahead_notified_at = NOW() WHERE id = $1 AND org_id = $2`, [
      twoAhead.id,
      params.orgId,
    ]);
  }
}

export async function transitionAppointment(params: {
  orgId: string;
  appointmentId: string;
  to: AppointmentStatus;
  actor: string;
  reason?: string;
}): Promise<TransitionResult> {
  const db = runner();
  const current = await db.query(
    `SELECT a.status, a.branch_id, a.provider_id, a.session_date,
            COALESCE(a.patient_id, c.patient_id) AS resolved_patient_id,
            c.name AS contact_name
     FROM appointments a
     LEFT JOIN contacts c ON c.id = a.contact_id
     WHERE a.id = $1 AND a.org_id = $2`,
    [params.appointmentId, params.orgId]
  );
  if (current.length === 0) return { ok: false, error: 'NOT_FOUND' };
  const row = current[0];
  const from = row.status as AppointmentStatus;
  if (!canTransition(from, params.to)) return { ok: false, error: 'INVALID_TRANSITION', from, to: params.to };

  const updated = await db.query(
    `UPDATE appointments SET
       status = $3,
       actual_start = CASE WHEN $3 = 'in_visit' THEN NOW() WHEN $3 = 'booked' THEN NULL ELSE actual_start END,
       actual_end = CASE WHEN $3 = 'completed' THEN NOW() WHEN $3 = 'booked' THEN NULL ELSE actual_end END,
       updated_at = NOW()
     WHERE id = $1 AND org_id = $2 AND status = $4
     RETURNING id`,
    [params.appointmentId, params.orgId, params.to, from]
  );
  if (updated.length === 0) return { ok: false, error: 'INVALID_TRANSITION', from, to: params.to };

  await db.query(
    `INSERT INTO appointment_events (id, org_id, appointment_id, event_type, from_status, to_status, actor, reason)
     VALUES ($1, $2, $3, 'status_changed', $4, $5, $6, $7)`,
    [makeId('evt'), params.orgId, params.appointmentId, from, params.to, params.actor, params.reason ?? null]
  );

  // Dynamic queue-triggered notifications (fire-and-catch so DB state never rolls back on network errors)
  if (params.to === 'in_visit' && row.session_date) {
    notifyDynamicQueueTurn({
      orgId: params.orgId,
      branchId: row.branch_id as string,
      providerId: row.provider_id as string,
      sessionDate: row.session_date as string,
    }).catch(() => {});
  }

  // Optional opt-in Mobile Exam-Room Case Brief for follow-up arrivals
  if ((params.to === 'arrived' || params.to === 'in_visit') && row.resolved_patient_id) {
    (async () => {
      const autoRows = await db.query(
        `SELECT staff_mobile_brief_enabled FROM automation_settings WHERE org_id = $1 LIMIT 1`,
        [params.orgId]
      );
      if (!autoRows[0]?.staff_mobile_brief_enabled) return;
      const prvRows = await db.query(
        `SELECT phone, display_name_ar FROM providers WHERE id = $1 AND org_id = $2 LIMIT 1`,
        [row.provider_id, params.orgId]
      );
      const docPhone = prvRows[0]?.phone as string | null;
      if (!docPhone) return;
      const patRows = await db.query(
        `SELECT name, primary_concern, last_visit_date FROM patients WHERE id = $1 AND org_id = $2 LIMIT 1`,
        [row.resolved_patient_id, params.orgId]
      );
      if (!patRows[0]) return;
      await sendStaffWhatsAppMessage({
        orgId: params.orgId,
        phone: docPhone,
        reason: 'staff_arrival_brief',
        text: `ملخص وصول حالة متابعة:\nالمريض: ${patRows[0].name}\nالشكوى الأساسية: ${patRows[0].primary_concern || 'غير محددة'}\nآخر زيارة: ${patRows[0].last_visit_date || '—'}`,
      });
    })().catch(() => {});
  }

  return { ok: true, from, to: params.to };
}

export async function rescheduleAppointmentBlock(params: {
  orgId: string;
  appointmentId: string;
  newStartAt: string;
  newDurationMin?: number;
  actor: string;
}): Promise<{ ok: boolean; error?: string }> {
  const db = runner();
  const existing = await db.query(
    `SELECT start_at, duration_min, session_date FROM appointments WHERE id = $1 AND org_id = $2 LIMIT 1`,
    [params.appointmentId, params.orgId]
  );
  if (!existing[0]) return { ok: false, error: 'NOT_FOUND' };

  const startMs = new Date(params.newStartAt).getTime();
  if (Number.isNaN(startMs)) return { ok: false, error: 'INVALID_START' };
  const durationMin = Math.max(5, Math.min(240, params.newDurationMin ?? Number(existing[0].duration_min || 15)));
  const newEndAt = new Date(startMs + durationMin * 60000).toISOString();
  const newDateKey = getCairoDateKey(new Date(startMs));

  await db.query(
    `UPDATE appointments
     SET start_at = $3::timestamptz, end_at = $4::timestamptz, duration_min = $5, session_date = $6, updated_at = NOW()
     WHERE id = $1 AND org_id = $2`,
    [params.appointmentId, params.orgId, new Date(startMs).toISOString(), newEndAt, durationMin, newDateKey]
  );

  await db.query(
    `INSERT INTO appointment_events (id, org_id, appointment_id, event_type, actor, payload)
     VALUES ($1, $2, $3, 'rescheduled', $4, $5::jsonb)`,
    [
      makeId('evt'),
      params.orgId,
      params.appointmentId,
      params.actor,
      JSON.stringify({
        prevStartAt: existing[0].start_at,
        newStartAt: new Date(startMs).toISOString(),
        durationMin,
      }),
    ]
  );

  return { ok: true };
}

export async function batchRescheduleTimelineBlocks(params: {
  orgId: string;
  sessionDateKey?: string;
  updates: Array<{
    id: string;
    kind: 'appointment' | 'break';
    newStartAt: string;
    newDurationMin: number;
  }>;
  actor: string;
}): Promise<{ ok: boolean; updatedCount: number; error?: string }> {
  const db = runner();
  let updatedCount = 0;

  for (const item of params.updates) {
    const startMs = new Date(item.newStartAt).getTime();
    if (Number.isNaN(startMs)) {
      return { ok: false, updatedCount, error: 'INVALID_START' };
    }
    const durationMin = Math.max(5, Math.min(240, Math.round(item.newDurationMin / 5) * 5));
    const newStartIso = new Date(startMs).toISOString();
    const newEndIso = new Date(startMs + durationMin * 60000).toISOString();

    if (item.kind === 'break') {
      const updated = await db.query(
        `UPDATE schedule_exceptions
         SET starts_at = $3::timestamptz, ends_at = $4::timestamptz
         WHERE id = $1 AND org_id = $2
         RETURNING id`,
        [item.id, params.orgId, newStartIso, newEndIso]
      );
      if (updated.length > 0) updatedCount++;
      continue;
    }

    const newDateKey = params.sessionDateKey || getCairoDateKey(new Date(startMs));
    const existing = await db.query(
      `SELECT start_at FROM appointments WHERE id = $1 AND org_id = $2 LIMIT 1`,
      [item.id, params.orgId]
    );
    if (!existing[0]) continue;

    await db.query(
      `UPDATE appointments
       SET start_at = $3::timestamptz, end_at = $4::timestamptz, duration_min = $5, session_date = $6, updated_at = NOW()
       WHERE id = $1 AND org_id = $2`,
      [item.id, params.orgId, newStartIso, newEndIso, durationMin, newDateKey]
    );

    await db.query(
      `INSERT INTO appointment_events (id, org_id, appointment_id, event_type, actor, payload)
       VALUES ($1, $2, $3, 'rescheduled', $4, $5::jsonb)`,
      [
        makeId('evt'),
        params.orgId,
        item.id,
        params.actor,
        JSON.stringify({
          prevStartAt: existing[0].start_at,
          newStartAt: newStartIso,
          durationMin,
        }),
      ]
    );
    updatedCount++;
  }

  return { ok: true, updatedCount };
}

export async function insertClinicBreak(params: {
  orgId: string;
  branchId: string;
  providerId: string;
  dateKey: string;
  fromIso: string;
  durationMin: number;
  label?: string;
  actor: string;
}): Promise<{ shiftedCount: number }> {
  const db = runner();
  const dur = Math.max(5, Math.min(90, params.durationMin));
  const shifted = await db.query(
    `UPDATE appointments
     SET start_at = start_at + ($5 || ' minutes')::interval,
         end_at = end_at + ($5 || ' minutes')::interval,
         updated_at = NOW()
     WHERE org_id = $1 AND branch_id = $2 AND provider_id = $3 AND session_date = $4
       AND start_at >= $6::timestamptz
       AND status IN ('booked', 'arrived', 'waiting')
     RETURNING id`,
    [params.orgId, params.branchId, params.providerId, params.dateKey, dur, params.fromIso]
  );

  const label = params.label?.trim() || 'Break / استراحة';
  await db.query(
    `INSERT INTO schedule_exceptions (id, org_id, provider_id, branch_id, starts_at, ends_at, exception_type, reason)
     VALUES ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz + ($6 || ' minutes')::interval, 'reduced_hours', $7)`,
    [makeId('exc'), params.orgId, params.providerId, params.branchId, params.fromIso, dur, label]
  );

  return { shiftedCount: shifted.length };
}

export interface AppointmentCaseBrief {
  patientId: string;
  name: string;
  age: number;
  sex: string;
  primaryConcern: string;
  lastVisitDate: string;
  activeMedications: Array<{ name: string; dosage: string; frequency: string }>;
  allergies: Array<{ substance: string; severity: string }>;
  latestVitals: Array<{ metric: string; value: string; unit: string }>;
  lastVisitTitle: string | null;
}

export async function fetchAppointmentCaseBrief(
  orgId: string,
  appointmentId: string
): Promise<AppointmentCaseBrief | null> {
  const db = runner();
  const aptRows = await db.query(
    `SELECT COALESCE(a.patient_id, c.patient_id) AS patient_id
     FROM appointments a
     LEFT JOIN contacts c ON c.id = a.contact_id
     WHERE a.id = $1 AND a.org_id = $2 LIMIT 1`,
    [appointmentId, orgId]
  );
  const patientId = aptRows[0]?.patient_id as string | null;
  if (!patientId) return null;

  const [patRows, medRows, algRows, vitRows, visitRows] = await Promise.all([
    db.query(
      `SELECT id, name, age, sex, primary_concern, last_visit_date FROM patients WHERE id = $1 AND org_id = $2 LIMIT 1`,
      [patientId, orgId]
    ),
    db.query(
      `SELECT name, dosage, frequency FROM medications WHERE patient_id = $1 AND org_id = $2 AND status = 'Active' LIMIT 6`,
      [patientId, orgId]
    ),
    db.query(
      `SELECT substance, severity FROM allergies WHERE patient_id = $1 AND org_id = $2 LIMIT 6`,
      [patientId, orgId]
    ),
    db.query(
      `SELECT metric, value, unit FROM vital_observations WHERE patient_id = $1 AND org_id = $2 ORDER BY measured_at DESC LIMIT 4`,
      [patientId, orgId]
    ),
    db.query(
      `SELECT title FROM visits WHERE patient_id = $1 AND org_id = $2 ORDER BY date DESC LIMIT 1`,
      [patientId, orgId]
    ),
  ]);

  const pat = patRows[0];
  if (!pat) return null;

  return {
    patientId: pat.id as string,
    name: pat.name as string,
    age: Number(pat.age || 0),
    sex: (pat.sex as string) || 'Other',
    primaryConcern: (pat.primary_concern as string) || '',
    lastVisitDate: (pat.last_visit_date as string) || '',
    activeMedications: medRows.map((m) => ({
      name: m.name as string,
      dosage: (m.dosage as string) || '',
      frequency: (m.frequency as string) || '',
    })),
    allergies: algRows.map((a) => ({
      substance: a.substance as string,
      severity: (a.severity as string) || '',
    })),
    latestVitals: vitRows.map((v) => ({
      metric: v.metric as string,
      value: v.value as string,
      unit: (v.unit as string) || '',
    })),
    lastVisitTitle: (visitRows[0]?.title as string | null) ?? null,
  };
}

export async function deleteAppointmentsForTests(orgId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await runner().query(`DELETE FROM appointments WHERE org_id = $1 AND id = ANY($2::text[])`, [orgId, ids]);
}

import type {
  AutomationSettingsRecord,
  VisitTypeRecord,
  WorkingHoursRecord,
} from '@/modules/config/repository';
import { diffDateKeys, getCairoDateKey, weekdayOfDateKey } from '@/lib/timezone';
import { isOvernightShift, parseTimeToMinutes } from '@/modules/config/schemas';
import { buildVerticalDayGrid } from '@/modules/registration/scheduleEngine';
import type {
  ClinicDayBlock,
  DoorQueueSnapshot,
  HourTimelineRow,
  QueueDoorStatus,
} from '@/modules/registration/types';
import type { BoardAppointment, BoardBreak, DayBoardSnapshot } from './repository';
import type { AppointmentStatus } from './types';

function getCairoHourMinute(isoStr: string): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(isoStr));
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '9') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return { hour, minute };
}

function getBusinessDayHourMinute(
  isoStr: string,
  businessDateKey: string
): { hour: number; minute: number } {
  const base = getCairoHourMinute(isoStr);
  const isoDateKey = getCairoDateKey(new Date(isoStr));
  const dayDelta = diffDateKeys(businessDateKey, isoDateKey);
  if (dayDelta >= 1) {
    return { hour: base.hour + dayDelta * 24, minute: base.minute };
  }
  return base;
}

function mapStatusToBlockStatus(status: AppointmentStatus): QueueDoorStatus {
  if (status === 'in_visit') return 'in_progress';
  if (status === 'arrived' || status === 'waiting') return 'arrived';
  if (status === 'completed') return 'completed';
  if (status === 'cancelled' || status === 'no_show') return 'cancelled';
  return 'booked';
}

export function resolveShiftHourBounds(
  workingHours: WorkingHoursRecord[],
  appointments: BoardAppointment[],
  dateKey: string,
  branchId: string,
  providerId?: string | null,
  breaks: BoardBreak[] = [],
  options?: { extraEarlyHours?: number; extraLateHours?: number }
): { startHour: number; endHour: number } {
  const wd = weekdayOfDateKey(dateKey);
  const matchingWh = workingHours.filter(
    (w) =>
      w.weekday === wd &&
      w.branchId === branchId &&
      (!providerId || w.providerId === providerId)
  );

  let minH = 23;
  let maxH = 0;

  for (const w of matchingWh) {
    const startMin = parseTimeToMinutes(w.startTime);
    const endMin =
      parseTimeToMinutes(w.endTime) + (isOvernightShift(w.startTime, w.endTime) ? 1440 : 0);
    const sh = Math.floor(startMin / 60);
    const eh = Math.min(29, Math.max(sh, Math.floor((endMin - 1) / 60)));
    minH = Math.min(minH, sh);
    maxH = Math.max(maxH, eh);
  }

  for (const a of appointments) {
    if (a.status === 'cancelled') continue;
    const s = getBusinessDayHourMinute(a.expectedStartAt || a.startAt, dateKey);
    const spanMin = Math.round((new Date(a.endAt).getTime() - new Date(a.startAt).getTime()) / 60000);
    const dur = Math.max(5, Math.min(240, a.durationMin ?? (spanMin > 0 ? spanMin : 15)));
    const endAbs = s.hour * 60 + s.minute + dur;
    const endH = Math.min(29, Math.floor((endAbs - 1) / 60));
    minH = Math.min(minH, s.hour);
    maxH = Math.max(maxH, endH);
  }

  for (const brk of breaks) {
    const s = getBusinessDayHourMinute(brk.startAt, dateKey);
    const endAbs = s.hour * 60 + s.minute + Math.max(5, brk.durationMin || 15);
    const endH = Math.min(29, Math.floor((endAbs - 1) / 60));
    minH = Math.min(minH, s.hour);
    maxH = Math.max(maxH, endH);
  }

  if (minH > maxH) {
    minH = 17;
    maxH = 22;
  }

  const extraEarly = Math.max(0, options?.extraEarlyHours ?? 0);
  const extraLate = Math.max(0, options?.extraLateHours ?? 0);
  return {
    startHour: Math.max(0, minH - extraEarly),
    endHour: Math.min(29, Math.max(minH + 1, maxH) + extraLate),
  };
}

export function computeEffectiveFeeEgp(
  appt: BoardAppointment,
  visitTypes: VisitTypeRecord[],
  automation: AutomationSettingsRecord
): { feeEgp: number; isFree: boolean } {
  const vt = visitTypes.find((v) => v.id === appt.visitTypeId);
  if (vt?.requiresPriorVisit) {
    if (automation.followupPolicyMode === 'free_within_days') {
      return { feeEgp: 0, isFree: true };
    }
    if (
      automation.followupPolicyMode === 'custom_price' ||
      automation.followupPolicyMode === 'reduced_fee'
    ) {
      const fee = automation.followupPriceEgp ?? vt.priceEgp;
      return { feeEgp: fee, isFree: fee === 0 };
    }
    if (automation.followupPolicyMode === 'same_as_consultation') {
      const consult = visitTypes.find((v) => !v.requiresPriorVisit);
      const fee = consult?.priceEgp ?? vt.priceEgp;
      return { feeEgp: fee, isFree: fee === 0 };
    }
  }
  const fee = appt.visitTypePriceEgp ?? vt?.priceEgp ?? 0;
  return { feeEgp: fee, isFree: fee === 0 };
}

export interface TimelineProjection {
  blocks: ClinicDayBlock[];
  rows: HourTimelineRow[];
  startHour: number;
  endHour: number;
  currentHour: number;
  doorQueue: DoorQueueSnapshot;
  appointmentById: Map<string, BoardAppointment>;
}

export function buildPostgresTimelineProjection(params: {
  orgId: string;
  branchId: string;
  providerId?: string | null;
  board: DayBoardSnapshot;
  workingHours: WorkingHoursRecord[];
  visitTypes: VisitTypeRecord[];
  automation: AutomationSettingsRecord;
  extraEarlyHours?: number;
  extraLateHours?: number;
}): TimelineProjection {
  const activeAppointments = params.board.appointments.filter((a) => a.status !== 'cancelled');
  const activeBreaks = params.board.breaks ?? [];
  const { startHour, endHour } = resolveShiftHourBounds(
    params.workingHours,
    activeAppointments,
    params.board.dateKey,
    params.branchId,
    params.providerId,
    activeBreaks,
    {
      extraEarlyHours: params.extraEarlyHours,
      extraLateHours: params.extraLateHours,
    }
  );

  const nowParts = getCairoHourMinute(new Date().toISOString());
  const adjustedNowHour =
    nowParts.hour < 6 && endHour >= 24 ? nowParts.hour + 24 : nowParts.hour;
  const currentHour = Math.max(startHour, Math.min(endHour, adjustedNowHour));

  const appointmentById = new Map<string, BoardAppointment>();
  const appointmentBlocks: ClinicDayBlock[] = activeAppointments.map((a, idx) => {
    appointmentById.set(a.id, a);
    const { hour, minute } = getBusinessDayHourMinute(
      a.expectedStartAt || a.startAt,
      params.board.dateKey
    );
    const clampedHour = Math.max(startHour, Math.min(endHour, hour));
    const queueStatus = mapStatusToBlockStatus(a.status);
    const { feeEgp, isFree } = computeEffectiveFeeEgp(a, params.visitTypes, params.automation);
    const spanMin = Math.round((new Date(a.endAt).getTime() - new Date(a.startAt).getTime()) / 60000);
    const scheduledDurationMin = Math.max(
      5,
      Math.min(240, a.durationMin ?? (spanMin > 0 ? spanMin : a.expectedDurationMin || 15))
    );

    return {
      id: a.id,
      orgId: params.orgId,
      clinicId: params.branchId,
      dateKey: params.board.dateKey,
      hourSlot: clampedHour,
      startMin: minute,
      durationMin: scheduledDurationMin,
      kind: a.isUrgent ? 'urgent' : 'cycle_step',
      patientId: a.patientId,
      patientName: a.dependentName ? `${a.dependentName} (${a.contactName})` : a.contactName || '—',
      patientPhone: a.contactPhone,
      guardianName: a.dependentName ? a.contactName : undefined,
      queueCode: a.queueNumber ? `#${a.queueNumber}` : `A-${String(idx + 1).padStart(2, '0')}`,
      stepIndex: 0,
      stepLabelAr: a.visitTypeNameAr || 'كشف',
      stepLabelEn: a.visitTypeNameEn || 'Consultation',
      queueStatus,
      feeEgp,
      paymentStatus: isFree ? 'free_followup' : a.status === 'completed' ? 'paid_cash' : 'unpaid',
      notes: a.notes || a.chiefComplaint || undefined,
      createdAt: a.startAt,
    };
  });

  const breakBlocks: ClinicDayBlock[] = activeBreaks.map((brk) => {
    const { hour, minute } = getBusinessDayHourMinute(brk.startAt, params.board.dateKey);
    const clampedHour = Math.max(startHour, Math.min(endHour, hour));
    return {
      id: brk.id,
      orgId: params.orgId,
      clinicId: params.branchId,
      dateKey: params.board.dateKey,
      hourSlot: clampedHour,
      startMin: minute,
      durationMin: Math.max(5, Math.min(120, brk.durationMin || 15)),
      kind: 'break',
      patientId: null,
      patientName: brk.label || 'Break / استراحة',
      queueCode: 'BRK',
      stepIndex: 0,
      stepLabelAr: brk.label || 'استراحة',
      stepLabelEn: brk.label || 'Break',
      queueStatus: 'booked',
      feeEgp: 0,
      paymentStatus: 'free_followup',
      createdAt: brk.startAt,
    };
  });

  const blocks: ClinicDayBlock[] = [...appointmentBlocks, ...breakBlocks];

  const rows = buildVerticalDayGrid(blocks, startHour, endHour);

  const activeBlock = blocks.find((b) => b.kind !== 'break' && b.queueStatus === 'in_progress') || null;
  const waitingQueue = blocks.filter((b) => b.kind !== 'break' && b.queueStatus === 'arrived');
  const bookedQueue = blocks.filter((b) => b.kind !== 'break' && b.queueStatus === 'booked');

  return {
    blocks,
    rows,
    startHour,
    endHour,
    currentHour,
    doorQueue: {
      activeBlock,
      waitingQueue,
      earlyHeldQueue: bookedQueue.slice(0, 6),
    },
    appointmentById,
  };
}

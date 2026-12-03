import { addDaysToDateKey, cairoLocalToUtc, diffDateKeys } from '@/lib/timezone';
import { isActiveStatus } from './transitions';
import type {
  AvailabilityOption,
  AvailabilityResult,
  BookingEvaluation,
  BookingReason,
  BusyAppointment,
  SchedulingContext,
} from './types';

interface Interval {
  start: number;
  end: number;
  blockId: string;
  mode: AvailabilityOption['mode'];
  capacity: number | null;
}

const MIN = 60_000;
const DEFAULT_QUEUE_CAPACITY = 100;
const DEFAULT_WAVE_CAPACITY = 10;

function subtractInterval(intervals: Interval[], cutStart: number, cutEnd: number): Interval[] {
  const result: Interval[] = [];
  for (const iv of intervals) {
    if (cutEnd <= iv.start || cutStart >= iv.end) {
      result.push(iv);
      continue;
    }
    if (cutStart > iv.start) result.push({ ...iv, end: cutStart });
    if (cutEnd < iv.end) result.push({ ...iv, start: cutEnd });
  }
  return result;
}

function intersectInterval(intervals: Interval[], keepStart: number, keepEnd: number): Interval[] {
  const result: Interval[] = [];
  for (const iv of intervals) {
    const start = Math.max(iv.start, keepStart);
    const end = Math.min(iv.end, keepEnd);
    if (end > start) result.push({ ...iv, start, end });
  }
  return result;
}

function applyScope(ctx: SchedulingContext) {
  return ctx.exceptions.filter(
    (e) =>
      (e.providerId === null || e.providerId === ctx.providerId) &&
      (e.branchId === null || e.branchId === ctx.branchId)
  );
}

function buildWindows(ctx: SchedulingContext): Interval[] {
  let windows: Interval[] = ctx.blocks
    .filter((b) => b.providerId === ctx.providerId && b.branchId === ctx.branchId)
    .map((b) => {
      const start = cairoLocalToUtc(ctx.dateKey, b.startTime).getTime();
      const endDateKey = b.endTime < b.startTime ? addDaysToDateKey(ctx.dateKey, 1) : ctx.dateKey;
      const end = cairoLocalToUtc(endDateKey, b.endTime).getTime();
      return {
        start,
        end,
        blockId: b.id,
        mode: b.bookingMode,
        capacity: b.capacity,
      };
    });

  const scoped = applyScope(ctx);

  for (const ex of scoped.filter((e) => e.type === 'extra_session')) {
    windows.push({
      start: ex.startsAt.getTime(),
      end: ex.endsAt.getTime(),
      blockId: `extra-${ex.startsAt.getTime()}`,
      mode: 'slots',
      capacity: null,
    });
  }
  for (const ex of scoped.filter((e) => e.type === 'reduced_hours')) {
    windows = intersectInterval(windows, ex.startsAt.getTime(), ex.endsAt.getTime());
  }
  for (const ex of scoped.filter((e) => e.type === 'off')) {
    windows = subtractInterval(windows, ex.startsAt.getTime(), ex.endsAt.getTime());
  }
  return windows.sort((a, b) => a.start - b.start);
}

function overlaps(aStart: number, aEnd: number, b: BusyAppointment): boolean {
  return aStart < b.endAt.getTime() && aEnd > b.startAt.getTime();
}

function activeBusy(ctx: SchedulingContext): BusyAppointment[] {
  return ctx.busy.filter((b) => b.providerId === ctx.providerId && isActiveStatus(b.status));
}

function dayLimit(ctx: SchedulingContext): number {
  const base = ctx.rules.daily_capacity;
  return ctx.isUrgent ? base : Math.max(0, base - ctx.rules.urgent_reserved);
}

export interface GenerateFlags {
  ignoreCapacity?: boolean;
  ignoreNotice?: boolean;
}

export function generateAvailability(ctx: SchedulingContext, flags: GenerateFlags = {}): AvailabilityResult {
  if (diffDateKeys(ctx.todayKey, ctx.dateKey) < 0) return { options: [], blockedReason: 'past' };
  if (diffDateKeys(ctx.todayKey, ctx.dateKey) > ctx.rules.max_days_ahead) {
    return { options: [], blockedReason: 'too_far' };
  }

  const windows = buildWindows(ctx);
  if (windows.length === 0) {
    const hadBlocks = ctx.blocks.some((b) => b.providerId === ctx.providerId && b.branchId === ctx.branchId);
    return { options: [], blockedReason: hadBlocks ? 'day_off' : 'no_hours' };
  }

  const busy = activeBusy(ctx);
  if (!flags.ignoreCapacity && busy.length >= dayLimit(ctx) && !ctx.rules.allow_overbook) {
    return { options: [], blockedReason: 'over_capacity' };
  }

  const earliest = flags.ignoreNotice ? 0 : ctx.now.getTime() + (ctx.isUrgent ? 0 : ctx.rules.min_notice_minutes * MIN);
  const duration = ctx.durationMin * MIN;
  const buffer = ctx.rules.buffer_minutes_between_visits * MIN;
  const options: AvailabilityOption[] = [];

  for (const w of windows) {
    if (w.mode === 'slots' || w.mode === 'hybrid') {
      for (let t = w.start; t + duration <= w.end; t += duration + buffer) {
        if (t < earliest) continue;
        const taken = busy.some((b) => overlaps(t, t + duration, b));
        if (!taken) {
          options.push({ blockId: w.blockId, mode: w.mode, startAt: new Date(t), endAt: new Date(t + duration), remaining: 1 });
        }
      }
    } else if (w.mode === 'waves') {
      const waveCount = Math.max(1, Math.ceil((w.end - w.start) / (60 * MIN)));
      const perWave = w.capacity ? Math.max(1, Math.ceil(w.capacity / waveCount)) : DEFAULT_WAVE_CAPACITY;
      for (let t = w.start; t < w.end; t += 60 * MIN) {
        const waveEnd = Math.min(t + 60 * MIN, w.end);
        if (waveEnd <= earliest) continue;
        const used = busy.filter(
          (b) => b.bookingMode === 'waves' && b.startAt.getTime() >= t && b.startAt.getTime() < waveEnd
        ).length;
        if (used < perWave) {
          options.push({
            blockId: w.blockId,
            mode: 'waves',
            startAt: new Date(t),
            endAt: new Date(waveEnd),
            remaining: perWave - used,
          });
        }
      }
    } else if (w.mode === 'queue') {
      if (w.end <= earliest) continue;
      const cap = w.capacity ?? DEFAULT_QUEUE_CAPACITY;
      const used = busy.filter(
        (b) => b.bookingMode === 'queue' && b.startAt.getTime() >= w.start && b.startAt.getTime() < w.end
      ).length;
      if (used < cap) {
        options.push({
          blockId: w.blockId,
          mode: 'queue',
          startAt: new Date(w.start),
          endAt: new Date(w.end),
          remaining: cap - used,
        });
      }
    }
  }

  return { options, blockedReason: options.length === 0 ? 'slot_unavailable' : null };
}

export function pickAlternatives(options: AvailabilityOption[], afterMs: number, count = 3): AvailabilityOption[] {
  return options.filter((o) => o.startAt.getTime() >= afterMs).slice(0, count);
}

function hasDuplicate(ctx: SchedulingContext): boolean {
  if (!ctx.contactId) return false;
  return activeBusy(ctx).some((b) => b.contactId === ctx.contactId);
}

export function evaluateBooking(ctx: SchedulingContext, requestedStartMs: number): BookingEvaluation {
  const strict = generateAvailability(ctx);
  const match = strict.options.find((o) => o.startAt.getTime() === requestedStartMs);

  if (match) {
    const reasons: BookingReason[] = [];
    if (hasDuplicate(ctx)) reasons.push('duplicate_contact');
    return { outcome: reasons.length ? 'pending_approval' : 'confirmed', reasons, option: match };
  }

  if (strict.blockedReason === 'past' || strict.blockedReason === 'too_far') {
    return { outcome: 'rejected', reasons: [strict.blockedReason], option: null };
  }
  if (strict.blockedReason === 'no_hours' || strict.blockedReason === 'day_off') {
    return { outcome: 'rejected', reasons: [strict.blockedReason], option: null };
  }

  const relaxed = generateAvailability(ctx, { ignoreCapacity: true, ignoreNotice: true });
  const relaxedMatch = relaxed.options.find((o) => o.startAt.getTime() === requestedStartMs);
  if (!relaxedMatch) {
    return { outcome: 'rejected', reasons: ['slot_unavailable'], option: null };
  }

  const reasons: BookingReason[] = [];
  const busy = activeBusy(ctx);
  if (busy.length >= dayLimit(ctx) && !ctx.rules.allow_overbook) reasons.push('over_capacity');
  const earliest = ctx.now.getTime() + (ctx.isUrgent ? 0 : ctx.rules.min_notice_minutes * MIN);
  if (relaxedMatch.startAt.getTime() < earliest) reasons.push('min_notice');
  if (hasDuplicate(ctx)) reasons.push('duplicate_contact');

  return {
    outcome: reasons.length ? 'pending_approval' : 'confirmed',
    reasons,
    option: relaxedMatch,
  };
}

export function estimateDurationMin(configuredMin: number, actualMinutes: number[], minSamples = 5): number {
  const recent = actualMinutes.filter((m) => m > 0 && m < 240).slice(-20);
  if (recent.length < minSamples) return configuredMin;
  const avg = recent.reduce((s, m) => s + m, 0) / recent.length;
  return Math.max(5, Math.min(240, Math.round(avg)));
}

export function suggestFollowupVisitTypeId(params: {
  lastCompletedAt: Date | null;
  now: Date;
  followupWindowDays: number;
  followupVisitTypeId: string | null;
  defaultVisitTypeId: string | null;
}): string | null {
  const { lastCompletedAt, now, followupWindowDays, followupVisitTypeId, defaultVisitTypeId } = params;
  if (lastCompletedAt && followupVisitTypeId) {
    const ageDays = (now.getTime() - lastCompletedAt.getTime()) / 86400000;
    if (ageDays <= followupWindowDays) return followupVisitTypeId;
  }
  return defaultVisitTypeId;
}

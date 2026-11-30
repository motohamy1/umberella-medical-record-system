import { describe, it, expect } from 'vitest';
import { BookingRulesSchema } from '@/modules/config/schemas';
import {
  addDaysToDateKey,
  cairoLocalToUtc,
  diffDateKeys,
  weekdayOfDateKey,
} from '@/lib/timezone';
import {
  estimateDurationMin,
  evaluateBooking,
  generateAvailability,
  pickAlternatives,
  suggestFollowupVisitTypeId,
} from '@/modules/scheduling/engine';
import { normalizeEgyptPhone } from '@/modules/scheduling/phone';
import { canTransition, STATUS_TRANSITIONS } from '@/modules/scheduling/transitions';
import type {
  BusyAppointment,
  ExceptionWindow,
  SchedulingContext,
  WorkingBlock,
} from '@/modules/scheduling/types';
import { en, ar } from '@/i18n';

const SUNDAY = '2026-11-29';
const NOW = cairoLocalToUtc('2026-11-22', '10:00');

function block(overrides: Partial<WorkingBlock> = {}): WorkingBlock {
  return {
    id: 'blk-1',
    providerId: 'prv-1',
    branchId: 'br-1',
    weekday: 0,
    startTime: '17:00',
    endTime: '18:00',
    bookingMode: 'slots',
    capacity: null,
    ...overrides,
  };
}

function busy(startHHMM: string, durationMin = 15, overrides: Partial<BusyAppointment> = {}): BusyAppointment {
  const startAt = cairoLocalToUtc(SUNDAY, startHHMM);
  return {
    providerId: 'prv-1',
    branchId: 'br-1',
    startAt,
    endAt: new Date(startAt.getTime() + durationMin * 60000),
    status: 'booked',
    bookingMode: 'slots',
    contactId: null,
    isUrgent: false,
    ...overrides,
  };
}

function ctx(overrides: Partial<SchedulingContext> = {}): SchedulingContext {
  return {
    dateKey: SUNDAY,
    todayKey: '2026-11-22',
    now: NOW,
    providerId: 'prv-1',
    branchId: 'br-1',
    durationMin: 15,
    rules: BookingRulesSchema.parse({}),
    isUrgent: false,
    contactId: null,
    blocks: [block()],
    exceptions: [],
    busy: [],
    ...overrides,
  };
}

describe('M3 Cairo time (DST-safe)', () => {
  it('converts Cairo wall-clock to UTC with the correct seasonal offset', () => {
    expect(cairoLocalToUtc('2026-12-10', '18:00').toISOString()).toBe('2026-12-10T16:00:00.000Z');
    expect(cairoLocalToUtc('2026-07-10', '18:00').toISOString()).toBe('2026-07-10T15:00:00.000Z');
    expect(cairoLocalToUtc('2026-04-23', '12:00').toISOString()).toBe('2026-04-23T10:00:00.000Z');
    expect(cairoLocalToUtc('2026-04-25', '12:00').toISOString()).toBe('2026-04-25T09:00:00.000Z');
  });

  it('computes weekday and date arithmetic on calendar keys', () => {
    expect(weekdayOfDateKey(SUNDAY)).toBe(0);
    expect(weekdayOfDateKey('2026-12-05')).toBe(6);
    expect(addDaysToDateKey('2026-12-30', 3)).toBe('2027-01-02');
    expect(diffDateKeys('2026-11-22', SUNDAY)).toBe(7);
  });
});

describe('M3 phone normalization', () => {
  it('normalizes Egyptian numbers to E.164 and rejects garbage', () => {
    expect(normalizeEgyptPhone('01001112233')).toBe('+201001112233');
    expect(normalizeEgyptPhone('+20 100 111 2233')).toBe('+201001112233');
    expect(normalizeEgyptPhone('201001112233')).toBe('+201001112233');
    expect(normalizeEgyptPhone('١٠٠١١١٢٢٣٣')).toBe('+201001112233');
    expect(normalizeEgyptPhone('0123')).toBeNull();
    expect(normalizeEgyptPhone('abc')).toBeNull();
    expect(normalizeEgyptPhone('')).toBeNull();
  });
});

describe('M3 availability: slots', () => {
  it('generates a slot grid from working hours in Cairo time', () => {
    const result = generateAvailability(ctx());
    expect(result.options).toHaveLength(4);
    expect(result.options[0].startAt.toISOString()).toBe(cairoLocalToUtc(SUNDAY, '17:00').toISOString());
    expect(result.options[3].startAt.toISOString()).toBe(cairoLocalToUtc(SUNDAY, '17:45').toISOString());
  });

  it('removes slots that overlap a booking but keeps adjacent ones', () => {
    const result = generateAvailability(ctx({ busy: [busy('17:15')] }));
    const times = result.options.map((o) => o.startAt.toISOString());
    expect(times).toHaveLength(3);
    expect(times).not.toContain(cairoLocalToUtc(SUNDAY, '17:15').toISOString());
    expect(times).toContain(cairoLocalToUtc(SUNDAY, '17:00').toISOString());
  });

  it('ignores cancelled and no-show bookings', () => {
    const result = generateAvailability(
      ctx({ busy: [busy('17:15', 15, { status: 'cancelled' }), busy('17:30', 15, { status: 'no_show' })] })
    );
    expect(result.options).toHaveLength(4);
  });

  it('respects the buffer between visits', () => {
    const rules = BookingRulesSchema.parse({ buffer_minutes_between_visits: 5 });
    const result = generateAvailability(ctx({ rules, blocks: [block({ endTime: '18:00' })] }));
    expect(result.options.map((o) => o.startAt.toISOString())).toEqual([
      cairoLocalToUtc(SUNDAY, '17:00').toISOString(),
      cairoLocalToUtc(SUNDAY, '17:20').toISOString(),
      cairoLocalToUtc(SUNDAY, '17:40').toISOString(),
    ]);
  });
});

describe('M3 availability: exceptions', () => {
  const dayStart = cairoLocalToUtc(SUNDAY, '00:00');
  const dayEnd = cairoLocalToUtc(SUNDAY, '23:59');

  it('blocks a whole day marked off', () => {
    const off: ExceptionWindow = { providerId: 'prv-1', branchId: null, startsAt: dayStart, endsAt: dayEnd, type: 'off' };
    const result = generateAvailability(ctx({ exceptions: [off] }));
    expect(result.options).toHaveLength(0);
    expect(result.blockedReason).toBe('day_off');
  });

  it('ignores exceptions that belong to another provider', () => {
    const off: ExceptionWindow = { providerId: 'prv-2', branchId: null, startsAt: dayStart, endsAt: dayEnd, type: 'off' };
    expect(generateAvailability(ctx({ exceptions: [off] })).options).toHaveLength(4);
  });

  it('clamps to reduced hours', () => {
    const reduced: ExceptionWindow = {
      providerId: null,
      branchId: null,
      startsAt: cairoLocalToUtc(SUNDAY, '17:00'),
      endsAt: cairoLocalToUtc(SUNDAY, '17:30'),
      type: 'reduced_hours',
    };
    expect(generateAvailability(ctx({ exceptions: [reduced] })).options).toHaveLength(2);
  });

  it('adds an extra session on a day with no regular hours', () => {
    const extra: ExceptionWindow = {
      providerId: 'prv-1',
      branchId: 'br-1',
      startsAt: cairoLocalToUtc(SUNDAY, '20:00'),
      endsAt: cairoLocalToUtc(SUNDAY, '20:30'),
      type: 'extra_session',
    };
    const result = generateAvailability(ctx({ blocks: [], exceptions: [extra] }));
    expect(result.options).toHaveLength(2);
  });

  it('reports no_hours when nothing is configured', () => {
    expect(generateAvailability(ctx({ blocks: [] })).blockedReason).toBe('no_hours');
  });
});

describe('M3 booking rules', () => {
  it('rejects past and too-far dates', () => {
    expect(generateAvailability(ctx({ todayKey: '2026-12-05' })).blockedReason).toBe('past');
    const far = ctx({ dateKey: '2026-12-30', todayKey: '2026-11-22' });
    expect(generateAvailability(far).blockedReason).toBe('too_far');
  });

  it('keeps urgent slots reserved for urgent cases only', () => {
    const rules = BookingRulesSchema.parse({ daily_capacity: 5, urgent_reserved: 2 });
    const three = [busy('17:00'), busy('17:15'), busy('17:30')];
    const normal = generateAvailability(ctx({ rules, busy: three }));
    expect(normal.options).toHaveLength(0);
    expect(normal.blockedReason).toBe('over_capacity');
    const urgent = generateAvailability(ctx({ rules, busy: three, isUrgent: true }));
    expect(urgent.options.length).toBeGreaterThan(0);
  });

  it('asks for approval instead of silently booking over capacity', () => {
    const rules = BookingRulesSchema.parse({ daily_capacity: 5, urgent_reserved: 2 });
    const three = [busy('17:00'), busy('17:15'), busy('17:30')];
    const evaluation = evaluateBooking(ctx({ rules, busy: three }), cairoLocalToUtc(SUNDAY, '17:45').getTime());
    expect(evaluation.outcome).toBe('pending_approval');
    expect(evaluation.reasons).toContain('over_capacity');
  });

  it('asks for approval when inside the minimum notice window', () => {
    const now = new Date(cairoLocalToUtc(SUNDAY, '17:00').getTime() - 30 * 60000);
    const c = ctx({ now, todayKey: SUNDAY });
    const evaluation = evaluateBooking(c, cairoLocalToUtc(SUNDAY, '17:00').getTime());
    expect(evaluation.outcome).toBe('pending_approval');
    expect(evaluation.reasons).toContain('min_notice');
  });

  it('flags a duplicate booking for the same contact on the same day', () => {
    const c = ctx({ contactId: 'ct-1', busy: [busy('17:00', 15, { contactId: 'ct-1' })] });
    const evaluation = evaluateBooking(c, cairoLocalToUtc(SUNDAY, '17:30').getTime());
    expect(evaluation.outcome).toBe('pending_approval');
    expect(evaluation.reasons).toContain('duplicate_contact');
  });

  it('confirms a clean booking and rejects a taken slot', () => {
    const c = ctx({ busy: [busy('17:15')] });
    expect(evaluateBooking(c, cairoLocalToUtc(SUNDAY, '17:00').getTime()).outcome).toBe('confirmed');
    const taken = evaluateBooking(c, cairoLocalToUtc(SUNDAY, '17:15').getTime());
    expect(taken.outcome).toBe('rejected');
    expect(taken.reasons).toContain('slot_unavailable');
  });

  it('offers the next three options as alternatives', () => {
    const options = generateAvailability(ctx()).options;
    const alternatives = pickAlternatives(options, cairoLocalToUtc(SUNDAY, '17:15').getTime(), 3);
    expect(alternatives).toHaveLength(3);
    expect(alternatives[0].startAt.toISOString()).toBe(cairoLocalToUtc(SUNDAY, '17:15').toISOString());
  });
});

describe('M3 booking modes', () => {
  it('splits capacity across hourly waves', () => {
    const wave = block({ bookingMode: 'waves', startTime: '18:00', endTime: '20:00', capacity: 4 });
    const firstWave = busy('18:00', 15, { bookingMode: 'waves' });
    const secondInFirstWave = busy('18:00', 15, { bookingMode: 'waves' });
    const result = generateAvailability(ctx({ blocks: [wave], busy: [firstWave, secondInFirstWave] }));
    expect(result.options).toHaveLength(1);
    expect(result.options[0].startAt.toISOString()).toBe(cairoLocalToUtc(SUNDAY, '19:00').toISOString());
    expect(result.options[0].remaining).toBe(2);
  });

  it('closes a queue session when it is full', () => {
    const queue = block({ bookingMode: 'queue', startTime: '18:00', endTime: '22:00', capacity: 2 });
    const open = generateAvailability(ctx({ blocks: [queue], busy: [busy('18:00', 15, { bookingMode: 'queue' })] }));
    expect(open.options).toHaveLength(1);
    expect(open.options[0].remaining).toBe(1);
    const full = generateAvailability(
      ctx({ blocks: [queue], busy: [busy('18:00', 15, { bookingMode: 'queue' }), busy('18:00', 15, { bookingMode: 'queue' })] })
    );
    expect(full.options).toHaveLength(0);
  });
});

describe('M3 expected duration and follow-up detection', () => {
  it('falls back to configured duration until enough history exists', () => {
    expect(estimateDurationMin(15, [10, 10, 10])).toBe(15);
    expect(estimateDurationMin(15, [10, 11, 9, 10, 10, 10])).toBe(10);
  });

  it('chooses the follow-up visit type inside the free window only', () => {
    const now = new Date('2026-11-29T12:00:00Z');
    const base = { now, followupWindowDays: 14, followupVisitTypeId: 'vt-follow', defaultVisitTypeId: 'vt-new' };
    expect(suggestFollowupVisitTypeId({ ...base, lastCompletedAt: new Date('2026-11-20T12:00:00Z') })).toBe('vt-follow');
    expect(suggestFollowupVisitTypeId({ ...base, lastCompletedAt: new Date('2026-10-01T12:00:00Z') })).toBe('vt-new');
    expect(suggestFollowupVisitTypeId({ ...base, lastCompletedAt: null })).toBe('vt-new');
  });
});

describe('M3 status transitions', () => {
  it('allows the clinic-day flow and blocks illegal jumps', () => {
    expect(canTransition('booked', 'arrived')).toBe(true);
    expect(canTransition('arrived', 'in_visit')).toBe(true);
    expect(canTransition('in_visit', 'completed')).toBe(true);
    expect(canTransition('completed', 'booked')).toBe(false);
    expect(canTransition('booked', 'completed')).toBe(false);
    expect(STATUS_TRANSITIONS.completed).toHaveLength(0);
  });
});

describe('M3 i18n parity', () => {
  it('has identical board keys in en and ar', () => {
    expect(Object.keys(en.board).sort()).toEqual(Object.keys(ar.board).sort());
  });
});

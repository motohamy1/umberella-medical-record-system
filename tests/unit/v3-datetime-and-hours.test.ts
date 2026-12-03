import { describe, it, expect } from 'vitest';
import {
  buildCalendarMonthGrid,
  formatTime12h,
  parseHHMM,
  toHHMM,
} from '@/components/primitives/DateTimePickers';
import {
  BulkSetWorkingHoursSchema,
  CreateWorkingHoursSchema,
  getShiftDurationMinutes,
  isOvernightShift,
  isValidWorkingShift,
} from '@/modules/config/schemas';
import { generateAvailability } from '@/modules/scheduling/engine';
import {
  buildPostgresTimelineProjection,
  resolveShiftHourBounds,
} from '@/modules/scheduling/timelineAdapter';

describe('V3 DatePicker, TimePicker & Flexible Clinic Hours', () => {
  it('converts 12h AM/PM with minutes cleanly to/from 24h HH:MM', () => {
    expect(parseHHMM('14:15')).toEqual({ hour24: 14, minute: 15, hour12: 2, period: 'PM' });
    expect(parseHHMM('00:05')).toEqual({ hour24: 0, minute: 5, hour12: 12, period: 'AM' });
    expect(parseHHMM('12:30')).toEqual({ hour24: 12, minute: 30, hour12: 12, period: 'PM' });

    expect(toHHMM(2, 15, 'PM')).toBe('14:15');
    expect(toHHMM(9, 45, 'PM')).toBe('21:45');
    expect(toHHMM(12, 0, 'AM')).toBe('00:00');
    expect(toHHMM(12, 0, 'PM')).toBe('12:00');

    expect(formatTime12h('14:15', 'en')).toBe('2:15 PM');
    expect(formatTime12h('21:45', 'ar')).toBe('9:45 م');
  });

  it('builds a 42-cell Egyptian calendar grid starting on Saturday', () => {
    // December 2026: Dec 1 is Tuesday -> Saturday before is Nov 28
    const grid = buildCalendarMonthGrid(2026, 11);
    expect(grid).toHaveLength(42);
    expect(grid[0]).toEqual({ dateKey: '2026-11-28', day: 28, inMonth: false });
    expect(grid[3]).toEqual({ dateKey: '2026-12-01', day: 1, inMonth: true });
  });

  it('auto-expands timeline bounds for overtime appointments and supports early/late hours', () => {
    const baseHours = [
      {
        id: 'wh-1',
        orgId: 'org-1',
        providerId: 'prv-1',
        branchId: 'br-1',
        weekday: 2, // Tuesday 2026-12-01
        startTime: '14:00',
        endTime: '21:00',
        bookingMode: 'hybrid' as const,
        capacity: 24,
      },
    ];

    const overtimeAppt = {
      id: 'apt-overtime',
      providerId: 'prv-1',
      branchId: 'br-1',
      visitTypeId: 'vt-1',
      visitTypeNameAr: 'كشف',
      visitTypeNameEn: 'Consult',
      visitTypeColor: '#00C2CB',
      visitTypePriceEgp: 400,
      contactId: 'ct-1',
      patientId: 'pat-1',
      contactName: 'سارة علي',
      contactPhone: '+201001112233',
      dependentName: null,
      dependentRelation: null,
      chiefComplaint: null,
      bookingMode: 'hybrid' as const,
      startAt: '2026-12-01T21:45:00+02:00',
      endAt: '2026-12-01T22:10:00+02:00',
      expectedStartAt: '2026-12-01T21:45:00+02:00',
      expectedDurationMin: 25,
      durationMin: 25,
      queueNumber: 1,
      status: 'booked' as const,
      confirmationState: 'confirmed' as const,
      isUrgent: false,
      source: 'secretary',
      notes: null,
      actualStart: null,
      actualEnd: null,
      patientConfirmedAt: null,
      reminder24hSentAt: null,
      reminder2hSentAt: null,
      twoAheadNotifiedAt: null,
      nextTurnNotifiedAt: null,
    };

    const expanded = resolveShiftHourBounds(
      baseHours,
      [overtimeAppt],
      '2026-12-01',
      'br-1',
      'prv-1',
      [],
      { extraEarlyHours: 1, extraLateHours: 0 }
    );
    expect(expanded.startHour).toBe(13); // 14:00 expanded 1h earlier
    expect(expanded.endHour).toBe(22); // 21:45 + 25m spills to 22:10
  });

  it('accepts overnight post-midnight shifts while still rejecting inverted daytime hours', () => {
    expect(isOvernightShift('13:25', '00:00')).toBe(true);
    expect(isOvernightShift('15:00', '02:00')).toBe(true);
    expect(getShiftDurationMinutes('13:25', '00:00')).toBe(635); // 10h 35m
    expect(getShiftDurationMinutes('15:00', '02:00')).toBe(660); // 11h
    expect(isValidWorkingShift('13:25', '00:00')).toBe(true);
    expect(isValidWorkingShift('15:00', '02:00')).toBe(true);
    expect(isValidWorkingShift('21:00', '14:00')).toBe(false);

    expect(
      CreateWorkingHoursSchema.safeParse({
        providerId: 'prv-1',
        branchId: 'br-1',
        weekday: 3,
        startTime: '13:25',
        endTime: '00:00',
        bookingMode: 'hybrid',
      }).success
    ).toBe(true);

    expect(
      BulkSetWorkingHoursSchema.safeParse({
        providerId: 'prv-1',
        branchId: 'br-1',
        weekdays: [6, 0, 1, 2, 3, 4],
        startTime: '15:00',
        endTime: '02:00',
        bookingMode: 'hybrid',
      }).success
    ).toBe(true);

    const res = CreateWorkingHoursSchema.safeParse({
      providerId: 'prv-1',
      branchId: 'br-1',
      weekday: 6,
      startTime: '21:00',
      endTime: '14:00',
      bookingMode: 'hybrid',
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].message).toContain('Closing time must be after opening time');
    }

    const bulk = BulkSetWorkingHoursSchema.safeParse({
      providerId: 'prv-1',
      branchId: 'br-1',
      weekdays: [6, 0, 1],
      startTime: '18:00',
      endTime: '18:00',
      bookingMode: 'slots',
    });
    expect(bulk.success).toBe(false);
  });

  it('projects post-midnight appointments on 3 PM -> 2 AM overnight shifts onto hours 24+ and generates availability past midnight', () => {
    const overnightHours = [
      {
        id: 'wh-overnight',
        orgId: 'org-1',
        providerId: 'prv-1',
        branchId: 'br-1',
        weekday: 3, // Wednesday 2026-12-02
        startTime: '15:00',
        endTime: '02:00',
        bookingMode: 'slots' as const,
        capacity: 30,
      },
    ];

    const lateNightAppt = {
      id: 'apt-late',
      providerId: 'prv-1',
      branchId: 'br-1',
      visitTypeId: 'vt-1',
      visitTypeNameAr: 'كشف',
      visitTypeNameEn: 'Consult',
      visitTypeColor: '#00C2CB',
      visitTypePriceEgp: 400,
      contactId: 'ct-1',
      patientId: 'pat-1',
      contactName: 'نور علي',
      contactPhone: '+201001112233',
      dependentName: null,
      dependentRelation: null,
      chiefComplaint: null,
      bookingMode: 'slots' as const,
      startAt: '2026-12-03T01:15:00+02:00',
      endAt: '2026-12-03T01:30:00+02:00',
      expectedStartAt: '2026-12-03T01:15:00+02:00',
      expectedDurationMin: 15,
      durationMin: 15,
      queueNumber: 1,
      status: 'booked' as const,
      confirmationState: 'confirmed' as const,
      isUrgent: false,
      source: 'whatsapp',
      notes: null,
      actualStart: null,
      actualEnd: null,
      patientConfirmedAt: null,
      reminder24hSentAt: null,
      reminder2hSentAt: null,
      twoAheadNotifiedAt: null,
      nextTurnNotifiedAt: null,
    };

    const proj = buildPostgresTimelineProjection({
      orgId: 'org-1',
      branchId: 'br-1',
      board: {
        dateKey: '2026-12-02',
        generatedAt: '2026-12-02T15:00:00+02:00',
        sessions: [],
        appointments: [lateNightAppt],
      },
      workingHours: overnightHours,
      visitTypes: [],
      automation: {
        botAutonomyLevel: 2,
        remindersEnabled: true,
        reminderHoursBefore: 24,
        notifyOnDelay: true,
        delayThresholdMin: 20,
        followupPolicyMode: 'custom_price',
        followupPriceEgp: 150,
        reminder24hEnabled: true,
        reminder2hEnabled: true,
        queueTwoAheadEnabled: true,
        queueNextEnabled: true,
        staffMobileBriefEnabled: false,
        staffEndOfShiftDigestEnabled: true,
        secretaryCanViewClinical: false,
        botWelcomeAr: null,
        botWelcomeEn: null,
      },
    });

    expect(proj.startHour).toBe(15);
    expect(proj.endHour).toBe(25); // 25 -> 1:00 AM (+1) row covering up to 2:00 AM (+1)
    expect(proj.blocks[0].hourSlot).toBe(25);
    expect(proj.blocks[0].startMin).toBe(15);

    const avail = generateAvailability({
      dateKey: '2026-12-02',
      todayKey: '2026-12-02',
      now: new Date('2026-12-02T10:00:00+02:00'),
      providerId: 'prv-1',
      branchId: 'br-1',
      durationMin: 30,
      rules: {
        daily_capacity: 30,
        urgent_reserved: 2,
        min_notice_minutes: 0,
        max_days_ahead: 14,
        followup_free_within_days: 14,
        allow_overbook: false,
        buffer_minutes_between_visits: 0,
      },
      isUrgent: false,
      contactId: null,
      blocks: overnightHours,
      exceptions: [],
      busy: [],
    });

    expect(avail.blockedReason).toBeNull();
    const optionIsos = avail.options.map((o) => o.startAt.toISOString());
    // 2026-12-03T01:30:00+02:00 === 2026-12-02T23:30:00.000Z
    expect(optionIsos).toContain('2026-12-02T23:30:00.000Z');
  });
});

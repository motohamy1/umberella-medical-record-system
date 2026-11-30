import { describe, it, expect } from 'vitest';
import {
  BookingRulesSchema,
  CreateWorkingHoursSchema,
  CreateVisitTypeSchema,
  SpecialtyTemplatePayloadSchema,
  UpdateAutomationSettingsSchema,
} from '@/modules/config/schemas';
import { SPECIALTY_TEMPLATES_SEED } from '@/modules/config/templates';
import { en, ar } from '@/i18n';

describe('M2 Configuration: Zod validation schemas', () => {
  it('applies sensible defaults to BookingRulesSchema and rejects invalid values', () => {
    const parsed = BookingRulesSchema.parse({});
    expect(parsed.daily_capacity).toBe(25);
    expect(parsed.urgent_reserved).toBe(3);
    expect(parsed.followup_free_within_days).toBe(14);
    expect(parsed.allow_overbook).toBe(false);

    expect(() => BookingRulesSchema.parse({ daily_capacity: 0 })).toThrow();
    expect(() => BookingRulesSchema.parse({ max_days_ahead: -5 })).toThrow();
  });

  it('rejects working hours where endTime <= startTime or invalid HH:MM', () => {
    const valid = CreateWorkingHoursSchema.safeParse({
      providerId: 'prv-1',
      branchId: 'br-1',
      weekday: 6,
      startTime: '17:00',
      endTime: '21:00',
      bookingMode: 'waves',
      capacity: 20,
    });
    expect(valid.success).toBe(true);

    const inverted = CreateWorkingHoursSchema.safeParse({
      providerId: 'prv-1',
      branchId: 'br-1',
      weekday: 6,
      startTime: '21:00',
      endTime: '17:00',
      bookingMode: 'slots',
    });
    expect(inverted.success).toBe(false);

    const badFormat = CreateWorkingHoursSchema.safeParse({
      providerId: 'prv-1',
      branchId: 'br-1',
      weekday: 6,
      startTime: '25:99',
      endTime: '26:00',
      bookingMode: 'slots',
    });
    expect(badFormat.success).toBe(false);
  });

  it('validates informational priceEgp >= 0 and autonomy levels 1|2|3 only', () => {
    expect(
      CreateVisitTypeSchema.safeParse({
        nameAr: 'كشف',
        nameEn: 'Consult',
        durationMin: 15,
        priceEgp: -10,
      }).success
    ).toBe(false);

    expect(
      UpdateAutomationSettingsSchema.safeParse({
        botAutonomyLevel: 4,
        remindersEnabled: true,
        reminderHoursBefore: 24,
        notifyOnDelay: true,
        delayThresholdMin: 20,
      }).success
    ).toBe(false);
  });
});

describe('M2 Configuration: Data-driven specialty templates', () => {
  it('validates every seeded specialty template cleanly with AR/EN names and visit types', () => {
    expect(SPECIALTY_TEMPLATES_SEED.length).toBeGreaterThanOrEqual(4);
    const keys = SPECIALTY_TEMPLATES_SEED.map((t) => t.key);
    expect(keys).toContain('dermatology');
    expect(keys).toContain('pediatrics');
    expect(keys).toContain('obgyn');

    for (const tpl of SPECIALTY_TEMPLATES_SEED) {
      const result = SpecialtyTemplatePayloadSchema.safeParse(tpl);
      expect(result.success).toBe(true);
    }
  });
});

describe('M2 Configuration: i18n settings parity', () => {
  it('has identical settings keys in en and ar copy decks', () => {
    expect(Object.keys(en.settings).sort()).toEqual(Object.keys(ar.settings).sort());
  });
});

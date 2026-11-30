import { describe, it, expect } from 'vitest';
import { CAIRO_TIMEZONE, getCairoDateKey, getCairoHour, formatCairoDate } from '@/lib/timezone';
import { en, ar, isRtl } from '@/i18n';
import { isStaffRole, STAFF_HOME_PATH } from '@/lib/auth/role';
import { computeDaySummary } from '@/modules/registration/scheduleEngine';
import type { ClinicDayBlock } from '@/modules/registration/types';

describe('M1 Foundation: Timezone (Africa/Cairo)', () => {
  it('uses Africa/Cairo timezone and formats YYYY-MM-DD date keys', () => {
    expect(CAIRO_TIMEZONE).toBe('Africa/Cairo');
    const dateKey = getCairoDateKey(new Date('2026-06-15T12:00:00Z'));
    expect(dateKey).toBe('2026-06-15');
    expect(getCairoHour(new Date('2026-01-15T10:00:00Z'))).toBe(12);
    expect(formatCairoDate('2026-06-15T12:00:00Z', 'en')).toContain('2026');
  });
});

describe('M1 Foundation: i18n parity & removed domains', () => {
  it('keeps en and ar top-level namespaces in sync and removes patientHome/payment keys', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ar).sort());
    expect('patientHome' in en).toBe(false);
    expect('patientHome' in ar).toBe(false);
    expect('paidCash' in en.registration).toBe(false);
    expect('paidWallet' in ar.registration).toBe(false);
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('en')).toBe(false);
  });
});

describe('M1 Foundation: Staff-only auth roles', () => {
  it('accepts only staff roles and rejects patient role', () => {
    expect(STAFF_HOME_PATH).toBe('/clinic');
    expect(isStaffRole('owner')).toBe(true);
    expect(isStaffRole('doctor')).toBe(true);
    expect(isStaffRole('secretary')).toBe(true);
    expect(isStaffRole('nurse')).toBe(true);
    expect(isStaffRole('patient')).toBe(false);
    expect(isStaffRole(null)).toBe(false);
  });
});

describe('M1 Foundation: Payment-free day operations summary', () => {
  it('computes booked/arrived/completed/free-followup counts without cash ledger fields', () => {
    const sample: ClinicDayBlock[] = [
      {
        id: 'b1',
        orgId: 'org-1',
        clinicId: 'clinic-1',
        dateKey: '2026-06-15',
        hourSlot: 18,
        startMin: 0,
        durationMin: 15,
        kind: 'cycle_step',
        patientId: null,
        patientName: 'Test Contact 1',
        queueCode: 'A-01',
        stepIndex: 0,
        stepLabelEn: 'Consult',
        stepLabelAr: 'كشف',
        queueStatus: 'completed',
        feeEgp: 400,
        createdAt: '2026-06-15T15:00:00Z',
      },
      {
        id: 'b2',
        orgId: 'org-1',
        clinicId: 'clinic-1',
        dateKey: '2026-06-15',
        hourSlot: 18,
        startMin: 15,
        durationMin: 10,
        kind: 'cycle_step',
        patientId: null,
        patientName: 'Test Contact 2',
        queueCode: 'A-02',
        stepIndex: 1,
        stepLabelEn: 'Follow-up',
        stepLabelAr: 'استشارة',
        queueStatus: 'arrived',
        feeEgp: 0,
        createdAt: '2026-06-15T15:05:00Z',
      },
    ];

    const summary = computeDaySummary(sample);
    expect(summary.totalBookedCount).toBe(2);
    expect(summary.completedCount).toBe(1);
    expect(summary.arrivedCount).toBe(1);
    expect(summary.freeFollowupsCount).toBe(1);
  });
});

import { describe, it, expect } from 'vitest';
import {
  computeTrialStatus,
  createEmptyDraftProfile,
  generateWeekPreview,
  listMissingProfileItems,
} from '@/modules/onboarding/schemas';
import { heuristicExtractIntoProfile } from '@/modules/onboarding/extractor';
import { en, ar } from '@/i18n';

describe('M4 Onboarding: 7-day trial & read-only expiry (Scenario #10)', () => {
  it('marks an active 7-day trial as writable with remaining days', () => {
    const now = new Date('2026-11-29T10:00:00Z');
    const ends = new Date('2026-12-06T10:00:00Z');
    const status = computeTrialStatus(ends, now);
    expect(status.isExpired).toBe(false);
    expect(status.isReadOnly).toBe(false);
    expect(status.daysRemaining).toBe(7);
  });

  it('switches to read-only mode once the 7-day trial expires', () => {
    const now = new Date('2026-12-07T10:00:00Z');
    const ends = new Date('2026-12-06T10:00:00Z');
    const status = computeTrialStatus(ends, now);
    expect(status.isExpired).toBe(true);
    expect(status.isReadOnly).toBe(true);
    expect(status.daysRemaining).toBe(0);
  });
});

describe('M4 Onboarding: Egyptian Arabic conversational extraction (Scenario #1)', () => {
  it('extracts specialty, branch, weekdays, hours, duration, follow-up window, and queue mode', () => {
    const empty = createEmptyDraftProfile();
    const res = heuristicExtractIntoProfile(
      empty,
      'بكشف جلدية سبت وتلات في المعادي من 6 لـ 10، الكشف ربع ساعة والاستشارة ببلاش خلال أسبوعين، وبحجز بالدور',
      'ar'
    );

    expect(res.updatedProfile.specialtyKey).toBe('dermatology');
    expect(res.updatedProfile.branches.length).toBe(1);
    expect(res.updatedProfile.branches[0].area).toContain('المعادي');
    expect(res.updatedProfile.workingHours.length).toBe(2);
    expect(res.updatedProfile.workingHours.map((w) => w.weekday).sort()).toEqual([2, 6]);
    expect(res.updatedProfile.workingHours[0].startTime).toBe('18:00');
    expect(res.updatedProfile.workingHours[0].endTime).toBe('22:00');
    expect(res.updatedProfile.workingHours[0].bookingMode).toBe('queue');
    expect(res.updatedProfile.bookingRules.followup_free_within_days).toBe(14);
    expect(res.updatedProfile.visitTypes.length).toBe(2);
    expect(res.updatedProfile.visitTypes[0].durationMin).toBe(15);
  });
});

describe('M4 Onboarding: Week schedule preview & completeness check', () => {
  it('builds a 7-day preview for a multi-branch dermatologist', () => {
    const profile = createEmptyDraftProfile();
    profile.orgName = 'Cairo Derm Clinic';
    profile.orgType = 'multi_branch';
    profile.branches = [
      { tempId: 'b1', nameAr: 'فرع المعادي', nameEn: 'Maadi', area: 'Maadi', address: '', phone: '' },
      { tempId: 'b2', nameAr: 'فرع التجمع', nameEn: 'New Cairo', area: 'New Cairo', address: '', phone: '' },
    ];
    profile.providers = [
      { tempId: 'p1', displayNameAr: 'د. سارة', displayNameEn: 'Dr. Sara', branchTempIds: ['b1', 'b2'] },
    ];
    profile.workingHours = [
      { tempId: 'w1', providerTempId: 'p1', branchTempId: 'b1', weekday: 6, startTime: '17:00', endTime: '21:00', bookingMode: 'slots', capacity: 16 },
      { tempId: 'w2', providerTempId: 'p1', branchTempId: 'b2', weekday: 2, startTime: '18:00', endTime: '22:00', bookingMode: 'queue', capacity: 20 },
    ];
    profile.visitTypes = [
      { tempId: 'v1', nameAr: 'كشف', nameEn: 'Consult', durationMin: 15, priceEgp: 450, color: '#0F6B6E', requiresPriorVisit: false, bookableByBot: true },
    ];

    expect(listMissingProfileItems(profile, 'en')).toHaveLength(0);
    const preview = generateWeekPreview(profile, 'en');
    expect(preview).toHaveLength(7);
    const sat = preview.find((d) => d.weekday === 6);
    const tue = preview.find((d) => d.weekday === 2);
    expect(sat?.sessions).toHaveLength(1);
    expect(sat?.sessions[0].branchName).toBe('Maadi');
    expect(tue?.sessions).toHaveLength(1);
    expect(tue?.sessions[0].branchName).toBe('New Cairo');
  });
});

describe('M4 Onboarding: i18n parity', () => {
  it('has identical onboarding keys in en and ar', () => {
    expect(Object.keys(en.onboarding).sort()).toEqual(Object.keys(ar.onboarding).sort());
  });
});

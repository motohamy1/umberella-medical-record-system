import { describe, it, expect } from 'vitest';
import {
  computeDurationSuggestions,
  flagRepeatNoShows,
  isEligibleForPatientFilePrompt,
  rankBusiestWeekdays,
} from '@/modules/insights/analytics';
import { en, ar } from '@/i18n';

describe('M7 Contact -> Patient File Flow (Scenario #8)', () => {
  it('ONLY prompts after a completed visit for a contact with no patient file; no-shows NEVER qualify', () => {
    expect(
      isEligibleForPatientFilePrompt({
        status: 'completed',
        contactId: 'ct-1',
        patientId: null,
        dismissedAt: null,
      })
    ).toBe(true);

    expect(
      isEligibleForPatientFilePrompt({
        status: 'no_show',
        contactId: 'ct-1',
        patientId: null,
        dismissedAt: null,
      })
    ).toBe(false);

    expect(
      isEligibleForPatientFilePrompt({
        status: 'booked',
        contactId: 'ct-1',
        patientId: null,
        dismissedAt: null,
      })
    ).toBe(false);

    expect(
      isEligibleForPatientFilePrompt({
        status: 'completed',
        contactId: 'ct-1',
        patientId: 'pat-existing',
        dismissedAt: null,
      })
    ).toBe(false);

    expect(
      isEligibleForPatientFilePrompt({
        status: 'completed',
        contactId: 'ct-1',
        patientId: null,
        dismissedAt: '2026-11-30T10:00:00Z',
      })
    ).toBe(false);
  });
});

describe('M7 Insights: Duration suggestions, repeat no-shows & busiest weekdays', () => {
  it('suggests duration updates only when sample count >= 3 and delta >= 3 min', () => {
    const suggestions = computeDurationSuggestions([
      {
        visitTypeId: 'vt-follow',
        nameAr: 'استشارة',
        nameEn: 'Follow-up',
        configuredMin: 15,
        actualMinutes: [10, 11, 12, 11],
      },
      {
        visitTypeId: 'vt-too-few',
        nameAr: 'كشف',
        nameEn: 'Consult',
        configuredMin: 20,
        actualMinutes: [10, 10],
      },
      {
        visitTypeId: 'vt-accurate',
        nameAr: 'سونار',
        nameEn: 'Ultrasound',
        configuredMin: 20,
        actualMinutes: [19, 20, 21, 20],
      },
    ]);

    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].visitTypeId).toBe('vt-follow');
    expect(suggestions[0].actualAvgMin).toBe(11);
    expect(suggestions[0].suggestedMin).toBe(10);
  });

  it('flags repeat no-shows (>=2) and ranks busiest weekdays', () => {
    const flagged = flagRepeatNoShows([
      { contactId: 'c1', name: 'A', phone: '+201001', noShowCount: 1, totalCount: 3 },
      { contactId: 'c2', name: 'B', phone: '+201002', noShowCount: 2, totalCount: 4 },
      { contactId: 'c3', name: 'C', phone: '+201003', noShowCount: 3, totalCount: 3 },
    ]);
    expect(flagged.map((x) => x.contactId)).toEqual(['c3', 'c2']);
    expect(flagged[0].noShowRatePct).toBe(100);

    const ranked = rankBusiestWeekdays(new Map([[6, 18], [0, 5], [2, 24]]));
    expect(ranked.map((r) => r.weekday)).toEqual([2, 6, 0]);
  });
});

describe('M7 i18n parity', () => {
  it('has identical insights keys in en and ar', () => {
    expect(Object.keys(en.insights).sort()).toEqual(Object.keys(ar.insights).sort());
  });
});

import { describe, it, expect } from 'vitest';
import {
  evaluateRules,
  isWithinUndoWindow,
  requiresHumanApproval,
  type ClinicRule,
} from '@/modules/automation/rulesEngine';
import { en, ar } from '@/i18n';

const SAMPLE_RULES: ClinicRule[] = [
  {
    id: 'r1',
    orgId: 'org-1',
    key: 'delay_notify',
    event: 'delay_reported',
    labelAr: 'إشعار التأخير',
    labelEn: 'Delay notification',
    condition: { min_delay_minutes: 20 },
    action: { type: 'notify_affected_contacts' },
    enabled: true,
  },
  {
    id: 'r2',
    orgId: 'org-1',
    key: 'disabled_rule',
    event: 'delay_reported',
    labelAr: 'معطلة',
    labelEn: 'Disabled',
    condition: { min_delay_minutes: 5 },
    action: { type: 'notify_staff' },
    enabled: false,
  },
];

describe('M6 Automation: Data-driven rules engine', () => {
  it('fires enabled rules when delay meets threshold and skips below threshold or disabled rules', () => {
    expect(evaluateRules(SAMPLE_RULES, { event: 'delay_reported', delayMinutes: 15 })).toHaveLength(0);
    const fired = evaluateRules(SAMPLE_RULES, { event: 'delay_reported', delayMinutes: 40 });
    expect(fired).toHaveLength(1);
    expect(fired[0].actionType).toBe('notify_affected_contacts');
  });
});

describe('M6 Automation: Autonomy levels & mandatory day-cancel approval (Scenarios #6 & #7)', () => {
  it('ALWAYS requires human approval for cancel_day and bulk_reschedule even at autonomy level 3', () => {
    expect(requiresHumanApproval({ actionType: 'cancel_day', autonomyLevel: 3, passedAllRules: true })).toBe(true);
    expect(requiresHumanApproval({ actionType: 'bulk_reschedule', autonomyLevel: 3, passedAllRules: true })).toBe(true);
  });

  it('enforces autonomy levels 1, 2, and 3 for bookings', () => {
    expect(requiresHumanApproval({ actionType: 'approve_booking', autonomyLevel: 1, passedAllRules: true })).toBe(true);
    expect(requiresHumanApproval({ actionType: 'approve_booking', autonomyLevel: 2, passedAllRules: true })).toBe(false);
    expect(requiresHumanApproval({ actionType: 'approve_booking', autonomyLevel: 2, passedAllRules: false })).toBe(true);
    expect(requiresHumanApproval({ actionType: 'approve_booking', autonomyLevel: 3, passedAllRules: false })).toBe(false);
  });
});

describe('M6 Automation: 10-minute Undo window', () => {
  it('allows undo within 10 minutes and blocks after 10 minutes', () => {
    const now = new Date('2026-11-30T18:10:00Z');
    expect(isWithinUndoWindow('2026-11-30T18:05:00Z', now, 10)).toBe(true);
    expect(isWithinUndoWindow('2026-11-30T17:59:00Z', now, 10)).toBe(false);
  });
});

describe('M6 i18n parity', () => {
  it('has identical automation keys in en and ar', () => {
    expect(Object.keys(en.automation).sort()).toEqual(Object.keys(ar.automation).sort());
  });
});

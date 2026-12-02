import { describe, it, expect } from 'vitest';
import {
  filterOperationsByRole,
  heuristicPlanStaffCopilot,
} from '@/modules/ai-copilot/heuristic';
import { computeEffectiveFeeEgp } from '@/modules/scheduling/timelineAdapter';
import { computeBotQuotedPriceEgp } from '@/modules/bot/service';
import { heuristicExtractEhrFromText } from '@/modules/ehr/voiceDictation';
import type { ClinicConfigurationSnapshot } from '@/modules/config/repository';

describe('V3 Egyptian AI Copilot & Flexible Follow-Up Pricing', () => {
  it('parses Egyptian Arabic delay, neutral break, and follow-up fee customizations', () => {
    const delayPlan = heuristicPlanStaffCopilot({
      text: 'حصل ظرف وهتأخر 30 دقيقة النهارده',
      locale: 'ar',
      todayKey: '2026-12-01',
    });
    expect(delayPlan.operations).toContainEqual({
      type: 'report_delay',
      delayMin: 30,
      dateKey: '2026-12-01',
    });

    const breakPlan = heuristicPlanStaffCopilot({
      text: 'حط استراحة 15 دقيقة الساعة 8',
      locale: 'ar',
      todayKey: '2026-12-01',
    });
    expect(breakPlan.operations[0]).toMatchObject({
      type: 'insert_break',
      durationMin: 15,
      startTime: '20:00',
    });

    const feePlan = heuristicPlanStaffCopilot({
      text: 'خلي الإعادة بـ 150 جنيه',
      locale: 'ar',
      todayKey: '2026-12-01',
    });
    expect(feePlan.operations).toContainEqual({
      type: 'update_followup_policy',
      followupPolicyMode: 'custom_price',
      followupPriceEgp: 150,
    });
  });

  it('prevents secretaries from executing rule customization operations', () => {
    const plan = heuristicPlanStaffCopilot({
      text: 'خلي الإعادة بـ 150 جنيه وهتأخر 20 دقيقة',
      locale: 'ar',
      todayKey: '2026-12-01',
    });
    const secretaryOps = filterOperationsByRole(plan.operations, 'secretary');
    expect(secretaryOps.some((o) => o.type === 'update_followup_policy')).toBe(false);
    expect(secretaryOps.some((o) => o.type === 'report_delay')).toBe(true);
  });

  it('never assumes follow-up is free and follows custom doctor pricing', () => {
    const visitTypes = [
      {
        id: 'vt-consult',
        orgId: 'org-1',
        providerId: null,
        nameAr: 'كشف جديد',
        nameEn: 'New Consultation',
        durationMin: 20,
        priceEgp: 400,
        color: '#00C2CB',
        requiresPriorVisit: false,
        bookableByBot: true,
      },
      {
        id: 'vt-follow',
        orgId: 'org-1',
        providerId: null,
        nameAr: 'إعادة',
        nameEn: 'Follow-up',
        durationMin: 15,
        priceEgp: 0,
        color: '#A7C957',
        requiresPriorVisit: true,
        bookableByBot: true,
      },
    ];

    const customAutomation = {
      botAutonomyLevel: 2 as const,
      remindersEnabled: true,
      reminderHoursBefore: 24,
      notifyOnDelay: true,
      delayThresholdMin: 20,
      followupPolicyMode: 'custom_price' as const,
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
    };

    const dummyAppt = {
      id: 'apt-1',
      providerId: 'prv-1',
      branchId: 'br-1',
      visitTypeId: 'vt-follow',
      visitTypeNameAr: 'إعادة',
      visitTypeNameEn: 'Follow-up',
      visitTypeColor: '#A7C957',
      visitTypePriceEgp: 0,
      contactId: 'ct-1',
      patientId: null,
      contactName: 'Ahmed',
      contactPhone: '01000000001',
      dependentName: null,
      dependentRelation: null,
      chiefComplaint: null,
      bookingMode: 'slots' as const,
      startAt: '2026-12-01T18:00:00Z',
      endAt: '2026-12-01T18:15:00Z',
      expectedStartAt: '2026-12-01T18:00:00Z',
      expectedDurationMin: 15,
      queueNumber: null,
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

    expect(computeEffectiveFeeEgp(dummyAppt, visitTypes, customAutomation)).toEqual({
      feeEgp: 150,
      isFree: false,
    });

    const quote = computeBotQuotedPriceEgp(
      { visitTypes, automationSettings: customAutomation } as unknown as ClinicConfigurationSnapshot,
      'vt-follow'
    );
    expect(quote.priceEgp).toBe(150);

    const sameAsConsultQuote = computeBotQuotedPriceEgp(
      {
        visitTypes,
        automationSettings: { ...customAutomation, followupPolicyMode: 'same_as_consultation' },
      } as unknown as ClinicConfigurationSnapshot,
      'vt-follow'
    );
    expect(sameAsConsultQuote.priceEgp).toBe(400);
  });

  it('structures dictated Arabic/English clinical text into vitals, labs, allergies, and meds', () => {
    const draft = heuristicExtractEhrFromText(
      'المريض ضغطه 130/85 والحرارة 38.2، سكر 160، عنده حساسية من البنسلين، دواء Augmentin 1g'
    );
    expect(draft.vitals.some((v) => v.metric === 'pressure' && v.value === '130/85')).toBe(true);
    expect(draft.vitals.some((v) => v.metric === 'temp' && v.value === '38.2')).toBe(true);
    expect(draft.labs.some((l) => l.value === '160' && l.status === 'abnormal')).toBe(true);
    expect(draft.allergies.length).toBeGreaterThan(0);
    expect(draft.medications.length).toBeGreaterThan(0);
  });
});

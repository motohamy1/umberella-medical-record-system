'use server';

import { requireStaffPermission } from '@/lib/auth/context';
import {
  createAllergy,
  createImagingStudy,
  createLabResult,
  createMedication,
  createVisit,
  createVital,
} from '@/data/repository';
import {
  extractStructuredEhrFromVoice,
  StructuredEhrDraftSchema,
  type StructuredEhrDraft,
} from './voiceDictation';

export interface VoiceEhrActionResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export async function extractStructuredEhrDraftAction(input: {
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
  locale?: 'ar' | 'en';
}): Promise<VoiceEhrActionResult<StructuredEhrDraft>> {
  try {
    await requireStaffPermission('canAccessClinical');
    const data = await extractStructuredEhrFromVoice(input);
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Voice extraction failed' };
  }
}

export async function commitStructuredEhrDraftAction(input: {
  patientId: string;
  draft: StructuredEhrDraft;
}): Promise<VoiceEhrActionResult<{ savedCount: number }>> {
  try {
    const ctx = await requireStaffPermission('canAccessClinical');
    const parsed = StructuredEhrDraftSchema.parse(input.draft);
    const doctorName = ctx.name || ctx.email || 'Clinician';
    const today = new Date().toISOString().slice(0, 10);
    let savedCount = 0;

    if (parsed.visit) {
      await createVisit({
        patientId: input.patientId,
        title: parsed.visit.title,
        visitType: 'Clinic Consultation',
        reason: parsed.visit.reason || parsed.visit.title,
        notes: parsed.visit.notes,
        plan: parsed.visit.carePlan,
        status: 'completed',
        stage: 'after',
        occurredAt: today,
      });
      savedCount++;
    }

    for (const v of parsed.vitals) {
      await createVital({
        patientId: input.patientId,
        metric: v.metric,
        value: v.value,
        unit: v.unit,
        source: 'doctor',
        createdBy: doctorName,
      });
      savedCount++;
    }

    for (const m of parsed.medications) {
      await createMedication({
        patientId: input.patientId,
        name: m.name,
        strength: m.strength || 'Standard',
        dosesPerDay: m.dosesPerDay,
        route: 'Oral',
        instructions: m.instructions,
        createdBy: doctorName,
      });
      savedCount++;
    }

    for (const l of parsed.labs) {
      await createLabResult({
        patientId: input.patientId,
        testName: l.testName,
        value: l.value,
        unit: l.unit,
        status: l.status,
        createdBy: doctorName,
      });
      savedCount++;
    }

    for (const img of parsed.imaging) {
      await createImagingStudy({
        patientId: input.patientId,
        modality: img.modality,
        title: img.title,
        reportText: img.reportText,
      });
      savedCount++;
    }

    for (const alg of parsed.allergies) {
      await createAllergy({
        patientId: input.patientId,
        substance: alg.substance,
        reaction: alg.reaction,
        severity: alg.severity,
      });
      savedCount++;
    }

    return { success: true, data: { savedCount } };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to save records' };
  }
}

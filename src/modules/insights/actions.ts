'use server';

import { auth } from '@/lib/auth/server';
import {
  applyDurationSuggestion,
  createPatientFileFromContact,
  dismissPatientFilePrompt,
  dispatchDueReminders,
  getClinicInsights,
  listCompletedContactsNeedingFile,
  type ClinicInsightsSnapshot,
  type CompletedContactPrompt,
} from './service';

export interface InsightsActionResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

async function requireStaff() {
  const { data } = await auth.getSession();
  if (!data?.user) throw new Error('UNAUTHORIZED');
  return data.user.name || data.user.email || data.user.id;
}

function wrapErr<T>(err: unknown, fallback: string): InsightsActionResult<T> {
  return { success: false, error: err instanceof Error ? err.message : fallback };
}

export async function fetchFilePromptsAction(
  orgId: string
): Promise<InsightsActionResult<CompletedContactPrompt[]>> {
  try {
    await requireStaff();
    return { success: true, data: await listCompletedContactsNeedingFile(orgId) };
  } catch (err) {
    return wrapErr(err, 'Failed to load completed visit prompts');
  }
}

export async function createPatientFileAction(input: {
  orgId: string;
  contactId: string;
  appointmentId: string;
  primaryConcern?: string;
}): Promise<InsightsActionResult<{ patientId: string; mrn: string }>> {
  try {
    const actor = await requireStaff();
    return { success: true, data: await createPatientFileFromContact({ ...input, actor }) };
  } catch (err) {
    return wrapErr(err, 'Failed to create patient file');
  }
}

export async function dismissFilePromptAction(input: {
  orgId: string;
  contactId: string;
}): Promise<InsightsActionResult<{ ok: true }>> {
  try {
    await requireStaff();
    await dismissPatientFilePrompt(input.orgId, input.contactId);
    return { success: true, data: { ok: true } };
  } catch (err) {
    return wrapErr(err, 'Failed to dismiss prompt');
  }
}

export async function fetchClinicInsightsAction(
  orgId: string
): Promise<InsightsActionResult<ClinicInsightsSnapshot>> {
  try {
    await requireStaff();
    return { success: true, data: await getClinicInsights(orgId) };
  } catch (err) {
    return wrapErr(err, 'Failed to load clinic insights');
  }
}

export async function applyDurationSuggestionAction(input: {
  orgId: string;
  visitTypeId: string;
  newDurationMin: number;
}): Promise<InsightsActionResult<{ ok: true }>> {
  try {
    await requireStaff();
    await applyDurationSuggestion(input.orgId, input.visitTypeId, input.newDurationMin);
    return { success: true, data: { ok: true } };
  } catch (err) {
    return wrapErr(err, 'Failed to apply duration suggestion');
  }
}

export async function runDueRemindersAction(
  orgId: string
): Promise<InsightsActionResult<{ sentCount: number }>> {
  try {
    await requireStaff();
    return { success: true, data: await dispatchDueReminders(orgId) };
  } catch (err) {
    return wrapErr(err, 'Failed to dispatch reminders');
  }
}

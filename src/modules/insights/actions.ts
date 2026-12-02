'use server';

import { requireStaffPermission } from '@/lib/auth/context';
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

async function requireStaff(orgId: string) {
  const ctx = await requireStaffPermission('canEditPatients', { orgId });
  return ctx.name || ctx.email || ctx.userId;
}

function wrapErr<T>(err: unknown, fallback: string): InsightsActionResult<T> {
  return { success: false, error: err instanceof Error ? err.message : fallback };
}

export async function fetchFilePromptsAction(
  orgId: string
): Promise<InsightsActionResult<CompletedContactPrompt[]>> {
  try {
    await requireStaff(orgId);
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
    const actor = await requireStaff(input.orgId);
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
    await requireStaff(input.orgId);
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
    await requireStaffPermission('canUseCopilotBriefs', { orgId });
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
    await requireStaffPermission('canCustomizeClinicRules', { orgId: input.orgId });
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
    await requireStaffPermission('canManageSchedule', { orgId });
    return { success: true, data: await dispatchDueReminders(orgId) };
  } catch (err) {
    return wrapErr(err, 'Failed to dispatch reminders');
  }
}

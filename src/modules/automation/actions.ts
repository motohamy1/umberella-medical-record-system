'use server';

import { requireStaffPermission } from '@/lib/auth/context';
import {
  decidePendingAction,
  getAutomationBoardSnapshot,
  reportDoctorDelay,
  requestCancelDay,
  toggleOrgRule,
  undoAppointmentEvent,
  type PendingActionRecord,
  type UndoableEventRecord,
} from './disruptions';
import type { ClinicRule } from './rulesEngine';

export interface AutomationActionResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

async function requireScheduleStaff(orgId: string, branchId?: string) {
  const ctx = await requireStaffPermission('canManageSchedule', { orgId, branchId });
  return ctx.name || ctx.email || ctx.userId;
}

async function requireReceptionStaff(orgId: string) {
  const ctx = await requireStaffPermission('canManageReception', { orgId });
  return ctx.name || ctx.email || ctx.userId;
}

function wrapErr<T>(err: unknown, fallback: string): AutomationActionResult<T> {
  return { success: false, error: err instanceof Error ? err.message : fallback };
}

export async function fetchAutomationSnapshotAction(orgId: string): Promise<
  AutomationActionResult<{
    rules: ClinicRule[];
    pendingActions: PendingActionRecord[];
    recentEvents: UndoableEventRecord[];
  }>
> {
  try {
    await requireScheduleStaff(orgId);
    return { success: true, data: await getAutomationBoardSnapshot(orgId) };
  } catch (err) {
    return wrapErr(err, 'Failed to load automation state');
  }
}

export async function reportDelayAction(input: {
  orgId: string;
  branchId: string;
  providerId: string;
  dateKey: string;
  delayMin: number;
}): Promise<AutomationActionResult<{ delayMin: number; notifiedCount: number }>> {
  try {
    const actor = await requireScheduleStaff(input.orgId, input.branchId);
    return { success: true, data: await reportDoctorDelay({ ...input, actor }) };
  } catch (err) {
    return wrapErr(err, 'Failed to report delay');
  }
}

export async function requestCancelDayAction(input: {
  orgId: string;
  branchId: string;
  providerId: string;
  dateKey: string;
  reason?: string;
}): Promise<AutomationActionResult<PendingActionRecord>> {
  try {
    const actor = await requireScheduleStaff(input.orgId, input.branchId);
    return { success: true, data: await requestCancelDay({ ...input, requestedBy: actor }) };
  } catch (err) {
    return wrapErr(err, 'Failed to request day cancellation');
  }
}

export async function decidePendingActionAction(input: {
  orgId: string;
  pendingActionId: string;
  decision: 'approved' | 'rejected';
}): Promise<AutomationActionResult<{ ok: boolean; notifiedCount: number }>> {
  try {
    const actor = await requireReceptionStaff(input.orgId);
    return { success: true, data: await decidePendingAction({ ...input, actor }) };
  } catch (err) {
    return wrapErr(err, 'Failed to process approval');
  }
}

export async function undoEventAction(input: {
  orgId: string;
  eventId: string;
}): Promise<AutomationActionResult<{ ok: boolean; error?: string }>> {
  try {
    const actor = await requireScheduleStaff(input.orgId);
    const res = await undoAppointmentEvent({ ...input, actor });
    return { success: res.ok, data: res, error: res.error };
  } catch (err) {
    return wrapErr(err, 'Failed to undo action');
  }
}

export async function toggleRuleAction(input: {
  orgId: string;
  ruleId: string;
  enabled: boolean;
}): Promise<AutomationActionResult<{ ok: true }>> {
  try {
    await requireStaffPermission('canCustomizeClinicRules', { orgId: input.orgId });
    await toggleOrgRule(input.orgId, input.ruleId, input.enabled);
    return { success: true, data: { ok: true } };
  } catch (err) {
    return wrapErr(err, 'Failed to update rule');
  }
}

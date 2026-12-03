'use server';

import { requireStaffPermission } from '@/lib/auth/context';
import {
  batchRescheduleTimelineBlocks,
  bookAppointment,
  fetchAppointmentCaseBrief,
  findAvailability,
  getDayBoard,
  insertClinicBreak,
  rescheduleAppointmentBlock,
  transitionAppointment,
  type AppointmentCaseBrief,
  type AvailabilityResponse,
  type BookAppointmentResult,
  type DayBoardSnapshot,
  type TransitionResult,
} from './repository';
import type { AppointmentStatus } from './types';

export interface SchedulingActionResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

async function requireStaff(orgId: string, branchId?: string): Promise<{ id: string; label: string }> {
  const ctx = await requireStaffPermission('canManageSchedule', { orgId, branchId });
  return { id: ctx.userId, label: ctx.name || ctx.email || ctx.userId };
}

function fail<T>(err: unknown, fallback: string): SchedulingActionResult<T> {
  const message = err instanceof Error ? err.message : fallback;
  return { success: false, error: message };
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export async function findAvailabilityAction(input: {
  orgId: string;
  providerId: string;
  branchId: string;
  dateKey: string;
  visitTypeId?: string | null;
  isUrgent?: boolean;
}): Promise<SchedulingActionResult<AvailabilityResponse>> {
  try {
    await requireStaff(input.orgId, input.branchId);
    if (!DATE_KEY.test(input.dateKey)) throw new Error('INVALID_DATE');
    return { success: true, data: await findAvailability(input) };
  } catch (err) {
    return fail(err, 'Failed to load availability');
  }
}

export async function bookAppointmentAction(input: {
  orgId: string;
  providerId: string;
  branchId: string;
  visitTypeId?: string | null;
  startAt: string;
  contactName: string;
  contactPhone: string;
  isUrgent?: boolean;
  notes?: string;
  override?: boolean;
  sessionDateKey?: string;
  dependentName?: string | null;
  dependentRelation?: string | null;
  chiefComplaint?: string | null;
  clientRequestId?: string;
}): Promise<SchedulingActionResult<BookAppointmentResult>> {
  try {
    const staff = await requireStaff(input.orgId, input.branchId);
    const data = await bookAppointment({ ...input, source: 'secretary', actor: staff.label });
    return { success: true, data };
  } catch (err) {
    return fail(err, 'Failed to book appointment');
  }
}

export async function fetchDayBoardAction(input: {
  orgId: string;
  branchId: string;
  dateKey: string;
  providerId?: string | null;
}): Promise<SchedulingActionResult<DayBoardSnapshot>> {
  try {
    await requireStaff(input.orgId, input.branchId);
    if (!DATE_KEY.test(input.dateKey)) throw new Error('INVALID_DATE');
    return { success: true, data: await getDayBoard(input) };
  } catch (err) {
    return fail(err, 'Failed to load day board');
  }
}

export async function transitionAppointmentAction(input: {
  orgId: string;
  appointmentId: string;
  to: AppointmentStatus;
  reason?: string;
}): Promise<SchedulingActionResult<TransitionResult>> {
  try {
    const staff = await requireStaff(input.orgId);
    const data = await transitionAppointment({ ...input, actor: staff.label });
    return { success: data.ok, data, error: data.ok ? undefined : data.error };
  } catch (err) {
    return fail(err, 'Failed to update appointment');
  }
}

export async function rescheduleAppointmentBlockAction(input: {
  orgId: string;
  appointmentId: string;
  newStartAt: string;
  newDurationMin?: number;
}): Promise<SchedulingActionResult<{ ok: boolean }>> {
  try {
    const staff = await requireStaff(input.orgId);
    const res = await rescheduleAppointmentBlock({ ...input, actor: staff.label });
    return { success: res.ok, data: { ok: res.ok }, error: res.error };
  } catch (err) {
    return fail(err, 'Failed to reschedule appointment');
  }
}

export async function batchRescheduleTimelineBlocksAction(input: {
  orgId: string;
  sessionDateKey?: string;
  updates: Array<{
    id: string;
    kind: 'appointment' | 'break';
    newStartAt: string;
    newDurationMin: number;
  }>;
}): Promise<SchedulingActionResult<{ ok: boolean; updatedCount: number }>> {
  try {
    const staff = await requireStaff(input.orgId);
    const res = await batchRescheduleTimelineBlocks({ ...input, actor: staff.label });
    return {
      success: res.ok,
      data: { ok: res.ok, updatedCount: res.updatedCount },
      error: res.error,
    };
  } catch (err) {
    return fail(err, 'Failed to reschedule timeline blocks');
  }
}

export async function insertClinicBreakAction(input: {
  orgId: string;
  branchId: string;
  providerId: string;
  dateKey: string;
  fromIso: string;
  durationMin: number;
  label?: string;
}): Promise<SchedulingActionResult<{ shiftedCount: number }>> {
  try {
    const staff = await requireStaff(input.orgId, input.branchId);
    const data = await insertClinicBreak({ ...input, actor: staff.label });
    return { success: true, data };
  } catch (err) {
    return fail(err, 'Failed to insert break');
  }
}

export async function fetchAppointmentCaseBriefAction(input: {
  orgId: string;
  appointmentId: string;
}): Promise<SchedulingActionResult<AppointmentCaseBrief | null>> {
  try {
    await requireStaffPermission('canAccessClinical', { orgId: input.orgId });
    const data = await fetchAppointmentCaseBrief(input.orgId, input.appointmentId);
    return { success: true, data };
  } catch (err) {
    return fail(err, 'Clinical access restricted');
  }
}

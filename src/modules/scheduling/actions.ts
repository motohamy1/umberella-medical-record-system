'use server';

import { auth } from '@/lib/auth/server';
import {
  bookAppointment,
  findAvailability,
  getDayBoard,
  transitionAppointment,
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

async function requireStaff(): Promise<{ id: string; label: string }> {
  const { data } = await auth.getSession();
  const user = data?.user;
  if (!user) throw new Error('UNAUTHORIZED');
  return { id: user.id, label: user.name || user.email || user.id };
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
    await requireStaff();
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
}): Promise<SchedulingActionResult<BookAppointmentResult>> {
  try {
    const staff = await requireStaff();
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
    await requireStaff();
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
    const staff = await requireStaff();
    const data = await transitionAppointment({ ...input, actor: staff.label });
    return { success: data.ok, data, error: data.ok ? undefined : data.error };
  } catch (err) {
    return fail(err, 'Failed to update appointment');
  }
}

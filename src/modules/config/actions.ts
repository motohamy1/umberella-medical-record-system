'use server';

import { auth } from '@/lib/auth/server';
import {
  applySpecialtyTemplate,
  createBranch,
  createProvider,
  createScheduleException,
  createVisitType,
  createWorkingHours,
  deleteBranch,
  deleteProvider,
  deleteScheduleException,
  deleteVisitType,
  deleteWorkingHours,
  getClinicConfigurationSnapshot,
  updateOrganization,
  upsertAutomationSettings,
  upsertOrgBookingRules,
  type ClinicConfigurationSnapshot,
} from './repository';
import {
  BookingRulesSchema,
  CreateBranchSchema,
  CreateProviderSchema,
  CreateScheduleExceptionSchema,
  CreateVisitTypeSchema,
  CreateWorkingHoursSchema,
  UpdateAutomationSettingsSchema,
  UpdateOrganizationSchema,
  type BookingRules,
  type CreateBranchInput,
  type CreateProviderInput,
  type CreateScheduleExceptionInput,
  type CreateVisitTypeInput,
  type CreateWorkingHoursInput,
  type UpdateAutomationSettingsInput,
  type UpdateOrganizationInput,
} from './schemas';

export interface ConfigActionResult<T = ClinicConfigurationSnapshot> {
  success: boolean;
  data?: T;
  error?: string;
}

function wrapError(err: unknown, fallback: string): ConfigActionResult<never> {
  return {
    success: false,
    error: err instanceof Error ? err.message : fallback,
  };
}

async function getSessionUserId(): Promise<string | undefined> {
  try {
    const { data } = await auth.getSession();
    return data?.user?.id ?? undefined;
  } catch {
    return undefined;
  }
}

export async function fetchClinicConfigAction(
  orgId?: string
): Promise<ConfigActionResult<ClinicConfigurationSnapshot>> {
  try {
    const userId = await getSessionUserId();
    const data = await getClinicConfigurationSnapshot(orgId, userId);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to load clinic configuration');
  }
}

export async function updateOrganizationAction(
  orgId: string,
  input: UpdateOrganizationInput
): Promise<ConfigActionResult> {
  try {
    const parsed = UpdateOrganizationSchema.parse(input);
    const data = await updateOrganization(orgId, parsed);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to update organization');
  }
}

export async function createBranchAction(
  orgId: string,
  input: CreateBranchInput
): Promise<ConfigActionResult> {
  try {
    const parsed = CreateBranchSchema.parse(input);
    const data = await createBranch(orgId, parsed);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to create branch');
  }
}

export async function deleteBranchAction(
  orgId: string,
  branchId: string
): Promise<ConfigActionResult> {
  try {
    const data = await deleteBranch(orgId, branchId);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to delete branch');
  }
}

export async function createProviderAction(
  orgId: string,
  input: CreateProviderInput
): Promise<ConfigActionResult> {
  try {
    const parsed = CreateProviderSchema.parse(input);
    const data = await createProvider(orgId, parsed);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to create provider');
  }
}

export async function deleteProviderAction(
  orgId: string,
  providerId: string
): Promise<ConfigActionResult> {
  try {
    const data = await deleteProvider(orgId, providerId);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to delete provider');
  }
}

export async function createVisitTypeAction(
  orgId: string,
  input: CreateVisitTypeInput
): Promise<ConfigActionResult> {
  try {
    const parsed = CreateVisitTypeSchema.parse(input);
    const data = await createVisitType(orgId, parsed);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to create visit type');
  }
}

export async function deleteVisitTypeAction(
  orgId: string,
  visitTypeId: string
): Promise<ConfigActionResult> {
  try {
    const data = await deleteVisitType(orgId, visitTypeId);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to delete visit type');
  }
}

export async function createWorkingHoursAction(
  orgId: string,
  input: CreateWorkingHoursInput
): Promise<ConfigActionResult> {
  try {
    const parsed = CreateWorkingHoursSchema.parse(input);
    const data = await createWorkingHours(orgId, parsed);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to save working hours');
  }
}

export async function deleteWorkingHoursAction(
  orgId: string,
  workingHoursId: string
): Promise<ConfigActionResult> {
  try {
    const data = await deleteWorkingHours(orgId, workingHoursId);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to delete working hours');
  }
}

export async function createScheduleExceptionAction(
  orgId: string,
  input: CreateScheduleExceptionInput
): Promise<ConfigActionResult> {
  try {
    const parsed = CreateScheduleExceptionSchema.parse(input);
    const data = await createScheduleException(orgId, parsed);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to create schedule exception');
  }
}

export async function deleteScheduleExceptionAction(
  orgId: string,
  exceptionId: string
): Promise<ConfigActionResult> {
  try {
    const data = await deleteScheduleException(orgId, exceptionId);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to delete schedule exception');
  }
}

export async function saveBookingRulesAction(
  orgId: string,
  rules: BookingRules
): Promise<ConfigActionResult> {
  try {
    const parsed = BookingRulesSchema.parse(rules);
    const data = await upsertOrgBookingRules(orgId, parsed);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to save booking rules');
  }
}

export async function saveAutomationSettingsAction(
  orgId: string,
  input: UpdateAutomationSettingsInput
): Promise<ConfigActionResult> {
  try {
    const parsed = UpdateAutomationSettingsSchema.parse(input);
    const data = await upsertAutomationSettings(orgId, parsed);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to save automation settings');
  }
}

export async function applySpecialtyTemplateAction(
  orgId: string,
  specialtyKey: string
): Promise<ConfigActionResult> {
  try {
    const data = await applySpecialtyTemplate(orgId, specialtyKey);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to apply specialty template');
  }
}

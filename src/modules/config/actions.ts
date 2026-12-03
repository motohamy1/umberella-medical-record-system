'use server';

import { ZodError } from 'zod';
import { getActiveStaffContext, requireStaffPermission } from '@/lib/auth/context';
import {
  applySpecialtyTemplate,
  bulkReplaceWorkingHours,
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
  updateWorkingHours,
  upsertAutomationSettings,
  upsertOrgBookingRules,
  type ClinicConfigurationSnapshot,
} from './repository';
import {
  BookingRulesSchema,
  BulkSetWorkingHoursSchema,
  CreateBranchSchema,
  CreateProviderSchema,
  CreateScheduleExceptionSchema,
  CreateVisitTypeSchema,
  CreateWorkingHoursSchema,
  UpdateAutomationSettingsSchema,
  UpdateOrganizationSchema,
  UpdateWorkingHoursSchema,
  type BookingRules,
  type BulkSetWorkingHoursInput,
  type CreateBranchInput,
  type CreateProviderInput,
  type CreateScheduleExceptionInput,
  type CreateVisitTypeInput,
  type CreateWorkingHoursInput,
  type UpdateAutomationSettingsInput,
  type UpdateOrganizationInput,
  type UpdateWorkingHoursInput,
} from './schemas';

export interface ConfigActionResult<T = ClinicConfigurationSnapshot> {
  success: boolean;
  data?: T;
  error?: string;
}

function wrapError(err: unknown, fallback: string): ConfigActionResult<never> {
  if (err instanceof ZodError) {
    const messages = Array.from(
      new Set(
        err.issues.map((issue) => {
          const msg = issue.message;
          if (msg.includes('HH:MM')) {
            return 'Please pick a valid start and end time (closing time must be after opening time).';
          }
          return msg;
        })
      )
    );
    return { success: false, error: messages.join(' ') || fallback };
  }
  if (err instanceof Error) {
    if (err.message === 'FORBIDDEN') {
      return { success: false, error: 'You do not have permission to change this setting.' };
    }
    if (err.message === 'UNAUTHENTICATED') {
      return { success: false, error: 'Please sign in again to continue.' };
    }
    if (err.message.trim().startsWith('[') || err.message.includes('NeonDbError')) {
      return { success: false, error: fallback };
    }
    return { success: false, error: err.message };
  }
  return { success: false, error: fallback };
}

export async function fetchClinicConfigAction(
  orgId?: string
): Promise<ConfigActionResult<ClinicConfigurationSnapshot>> {
  try {
    const ctx = await getActiveStaffContext(orgId);
    const data = await getClinicConfigurationSnapshot(ctx.orgId, ctx.userId);
    if (ctx.branchScopeIds) {
      const allowed = new Set(ctx.branchScopeIds);
      data.branches = data.branches.filter((b) => allowed.has(b.id));
      data.workingHours = data.workingHours.filter((w) => allowed.has(w.branchId));
      data.providers = data.providers.filter(
        (p) => p.branchIds.length === 0 || p.branchIds.some((bid) => allowed.has(bid))
      );
    }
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
    const ctx = await requireStaffPermission('canManageSettings', { orgId });
    const parsed = UpdateOrganizationSchema.parse(input);
    const data = await updateOrganization(ctx.orgId, parsed);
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
    const ctx = await requireStaffPermission('canManageSettings', { orgId });
    if (ctx.branchScopeIds) throw new Error('FORBIDDEN');
    const parsed = CreateBranchSchema.parse(input);
    const data = await createBranch(ctx.orgId, parsed);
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
    const ctx = await requireStaffPermission('canManageSettings', { orgId });
    if (ctx.branchScopeIds) throw new Error('FORBIDDEN');
    const data = await deleteBranch(ctx.orgId, branchId);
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
    const ctx = await requireStaffPermission('canManageSettings', { orgId });
    const parsed = CreateProviderSchema.parse(input);
    const data = await createProvider(ctx.orgId, parsed);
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
    const ctx = await requireStaffPermission('canManageSettings', { orgId });
    const data = await deleteProvider(ctx.orgId, providerId);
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
    const ctx = await requireStaffPermission('canManageSettings', { orgId });
    const parsed = CreateVisitTypeSchema.parse(input);
    const data = await createVisitType(ctx.orgId, parsed);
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
    const ctx = await requireStaffPermission('canManageSettings', { orgId });
    const data = await deleteVisitType(ctx.orgId, visitTypeId);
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
    const ctx = await requireStaffPermission('canManageSettings', { orgId, branchId: parsed.branchId });
    const data = await createWorkingHours(ctx.orgId, parsed);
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
    const ctx = await requireStaffPermission('canManageSettings', { orgId });
    const data = await deleteWorkingHours(ctx.orgId, workingHoursId);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to delete working hours');
  }
}

export async function updateWorkingHoursAction(
  orgId: string,
  workingHoursId: string,
  input: UpdateWorkingHoursInput
): Promise<ConfigActionResult> {
  try {
    const parsed = UpdateWorkingHoursSchema.parse(input);
    const ctx = await requireStaffPermission('canManageSettings', { orgId });
    const data = await updateWorkingHours(ctx.orgId, workingHoursId, parsed);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to update working hours');
  }
}

export async function bulkReplaceWorkingHoursAction(
  orgId: string,
  input: BulkSetWorkingHoursInput
): Promise<ConfigActionResult> {
  try {
    const parsed = BulkSetWorkingHoursSchema.parse(input);
    const ctx = await requireStaffPermission('canManageSettings', {
      orgId,
      branchId: parsed.branchId,
    });
    const data = await bulkReplaceWorkingHours(ctx.orgId, parsed);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to save weekly working hours');
  }
}

export async function createScheduleExceptionAction(
  orgId: string,
  input: CreateScheduleExceptionInput
): Promise<ConfigActionResult> {
  try {
    const parsed = CreateScheduleExceptionSchema.parse(input);
    const ctx = await requireStaffPermission('canManageSchedule', {
      orgId,
      branchId: parsed.branchId ?? undefined,
    });
    const data = await createScheduleException(ctx.orgId, parsed);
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
    const ctx = await requireStaffPermission('canManageSchedule', { orgId });
    const data = await deleteScheduleException(ctx.orgId, exceptionId);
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
    const ctx = await requireStaffPermission('canCustomizeClinicRules', { orgId });
    const parsed = BookingRulesSchema.parse(rules);
    const data = await upsertOrgBookingRules(ctx.orgId, parsed);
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
    const ctx = await requireStaffPermission('canManageSettings', { orgId });
    const parsed = UpdateAutomationSettingsSchema.parse(input);
    const data = await upsertAutomationSettings(ctx.orgId, parsed);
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
    const ctx = await requireStaffPermission('canCustomizeClinicRules', { orgId });
    const data = await applySpecialtyTemplate(ctx.orgId, specialtyKey);
    return { success: true, data };
  } catch (err) {
    return wrapError(err, 'Failed to apply specialty template');
  }
}

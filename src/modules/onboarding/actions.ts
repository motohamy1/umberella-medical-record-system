'use server';

import { cookies } from 'next/headers';
import { auth } from '@/lib/auth/server';
import { ACTIVE_ORG_COOKIE, PENDING_INVITE_COOKIE } from '@/lib/auth/context';
import { ONBOARDING_PATH, STAFF_HOME_PATH } from '@/lib/auth/role';
import { getClinicConfigurationSnapshot } from '@/modules/config/repository';
import {
  applySpecialtyTemplateToDraft,
  getOrCreateOnboardingSession,
  getOrgTrialStatus,
  getUserPrimaryOrgId,
  processOnboardingChatTurn,
  publishOnboardingProfile,
  resetSandboxOrgData,
  saveOnboardingDraft,
  type OnboardingSessionRecord,
} from './repository';
import type { ClinicOperatingProfile, OnboardingMode, OnboardingStep, TrialStatus } from './schemas';
import type { SpecialtyOption } from '@/modules/config/repository';

export interface OnboardingActionResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

async function requireUserId(): Promise<string> {
  const { data } = await auth.getSession();
  const userId = data?.user?.id;
  if (!userId) throw new Error('UNAUTHORIZED');
  return userId;
}

function wrapErr<T>(err: unknown, fallback: string): OnboardingActionResult<T> {
  return { success: false, error: err instanceof Error ? err.message : fallback };
}

export async function loadOnboardingAction(options?: { createNew?: boolean }): Promise<
  OnboardingActionResult<{ session: OnboardingSessionRecord; specialties: SpecialtyOption[] }>
> {
  try {
    const userId = await requireUserId();
    const [session, cfg] = await Promise.all([
      getOrCreateOnboardingSession(userId, Boolean(options?.createNew)),
      getClinicConfigurationSnapshot(),
    ]);
    return { success: true, data: { session, specialties: cfg.specialties } };
  } catch (err) {
    return wrapErr(err, 'Failed to load onboarding session');
  }
}

export async function updateOnboardingDraftAction(input: {
  sessionId: string;
  draftProfile: ClinicOperatingProfile;
  mode?: OnboardingMode;
  step?: OnboardingStep;
}): Promise<OnboardingActionResult<OnboardingSessionRecord>> {
  try {
    const userId = await requireUserId();
    const data = await saveOnboardingDraft({ ...input, userId });
    return { success: true, data };
  } catch (err) {
    return wrapErr(err, 'Failed to save draft');
  }
}

export async function preloadSpecialtyDraftAction(input: {
  sessionId: string;
  specialtyKey: string;
}): Promise<OnboardingActionResult<OnboardingSessionRecord>> {
  try {
    const userId = await requireUserId();
    const data = await applySpecialtyTemplateToDraft({ ...input, userId });
    return { success: true, data };
  } catch (err) {
    return wrapErr(err, 'Failed to preload specialty template');
  }
}

export async function sendOnboardingChatAction(input: {
  sessionId: string;
  message: string;
  locale: 'ar' | 'en';
}): Promise<OnboardingActionResult<{ session: OnboardingSessionRecord; usedModel: string }>> {
  try {
    const userId = await requireUserId();
    const data = await processOnboardingChatTurn({ ...input, userId });
    return { success: true, data };
  } catch (err) {
    return wrapErr(err, 'Failed to process onboarding message');
  }
}

export async function publishOnboardingAction(input: {
  sessionId: string;
  isSandbox: boolean;
}): Promise<OnboardingActionResult<{ orgId: string; session: OnboardingSessionRecord }>> {
  try {
    const userId = await requireUserId();
    const data = await publishOnboardingProfile({ ...input, userId });
    try {
      const store = await cookies();
      store.set(ACTIVE_ORG_COOKIE, data.orgId, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24 * 90,
      });
    } catch {
      // ignore outside request context
    }
    return { success: true, data };
  } catch (err) {
    return wrapErr(err, 'Failed to publish clinic profile');
  }
}

export async function resetSandboxAction(orgId: string): Promise<OnboardingActionResult<{ ok: true }>> {
  try {
    await requireUserId();
    await resetSandboxOrgData(orgId);
    return { success: true, data: { ok: true } };
  } catch (err) {
    return wrapErr(err, 'Failed to reset sandbox');
  }
}

export async function checkOrgTrialAction(orgId: string): Promise<OnboardingActionResult<TrialStatus>> {
  try {
    const data = await getOrgTrialStatus(orgId);
    return { success: true, data };
  } catch (err) {
    return wrapErr(err, 'Failed to check trial status');
  }
}

export async function resolvePostAuthPathAction(): Promise<string> {
  try {
    const store = await cookies();
    const pendingInvite = store.get(PENDING_INVITE_COOKIE)?.value;
    if (pendingInvite) {
      return `/invite/${pendingInvite}`;
    }
    const { data } = await auth.getSession();
    const userId = data?.user?.id;
    if (!userId) return STAFF_HOME_PATH;
    const orgId = await getUserPrimaryOrgId(userId);
    return orgId ? STAFF_HOME_PATH : ONBOARDING_PATH;
  } catch {
    return STAFF_HOME_PATH;
  }
}

export async function getCurrentOrgTrialAction(): Promise<OnboardingActionResult<TrialStatus>> {
  try {
    const { data } = await auth.getSession();
    const userId = data?.user?.id;
    const userOrgId = userId ? await getUserPrimaryOrgId(userId) : null;
    if (userOrgId) {
      const trial = await getOrgTrialStatus(userOrgId);
      return { success: true, data: trial };
    }
    const cfg = await getClinicConfigurationSnapshot();
    const trial = await getOrgTrialStatus(cfg.organization.id);
    return { success: true, data: trial };
  } catch (err) {
    return wrapErr(err, 'Failed to load trial status');
  }
}

'use server';

import { cookies } from 'next/headers';
import { auth } from '@/lib/auth/server';
import { PENDING_INVITE_COOKIE } from '@/lib/auth/context';
import { ONBOARDING_PATH, STAFF_HOME_PATH, sanitizeNextPath } from '@/lib/auth/role';
import { redirect } from 'next/navigation';

function describeAuthError(error: unknown): string {
  const err = error as { message?: string; status?: number } | undefined;
  const message = err?.message || 'Authentication failed.';
  if (err?.status === 404 || /not found/i.test(message)) {
    return 'Authentication service is not reachable. Check that NEON_AUTH_BASE_URL is the Auth URL from your Neon project (with Auth enabled) and redeploy.';
  }
  return message;
}

export async function signInAction(formData: FormData) {
  const email = formData.get('email') as string;
  const password = formData.get('password') as string;
  const nextPath = (formData.get('next') as string) || '';

  const { error } = await auth.signIn.email({ email, password });

  if (error) {
    return { error: describeAuthError(error) };
  }

  const safeNext = sanitizeNextPath(nextPath);
  if (safeNext) {
    redirect(safeNext);
  }
  const store = await cookies();
  const pendingInvite = store.get(PENDING_INVITE_COOKIE)?.value;
  if (pendingInvite) {
    redirect(`/invite/${pendingInvite}`);
  }
  redirect(STAFF_HOME_PATH);
}

export async function signUpAction(formData: FormData) {
  const email = formData.get('email') as string;
  const password = formData.get('password') as string;
  const name = (formData.get('name') as string) || email.split('@')[0];

  const { error } = await auth.signUp.email({ email, name, password });

  if (error) {
    return { error: describeAuthError(error) };
  }

  redirect(ONBOARDING_PATH);
}

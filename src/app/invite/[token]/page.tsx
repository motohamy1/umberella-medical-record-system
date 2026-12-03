import React, { Suspense } from 'react';
import { auth } from '@/lib/auth/server';
import { getInvitationByRawToken } from '@/modules/team/repository';
import { InviteAcceptClient } from './InviteAcceptClient';

async function InviteContent({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const [preview, sessionRes] = await Promise.all([
    getInvitationByRawToken(token).catch(() => null),
    auth.getSession().catch(() => ({ data: null })),
  ]);

  const user = sessionRes?.data?.user ?? null;

  return (
    <InviteAcceptClient
      rawToken={token}
      preview={preview}
      isSignedIn={Boolean(user?.id)}
      userEmail={user?.email ?? null}
    />
  );
}

export default function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <main className="min-h-[100dvh] bg-[var(--color-canvas)] flex items-center justify-center p-4">
      <Suspense
        fallback={
          <div className="w-8 h-8 rounded-full border-3 border-[var(--color-ink)] border-t-transparent animate-spin" />
        }
      >
        <InviteContent params={params} />
      </Suspense>
    </main>
  );
}

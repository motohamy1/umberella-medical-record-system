import React from 'react';
import { auth } from '@/lib/auth/server';
import { getInvitationByRawToken } from '@/modules/team/repository';
import { InviteAcceptClient } from './InviteAcceptClient';

export default async function InvitePage({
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
    <main className="min-h-[100dvh] bg-[var(--color-canvas)] flex items-center justify-center p-4">
      <InviteAcceptClient
        rawToken={token}
        preview={preview}
        isSignedIn={Boolean(user?.id)}
        userEmail={user?.email ?? null}
      />
    </main>
  );
}

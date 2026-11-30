'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { authClient } from '@/lib/auth/client';
import { STAFF_HOME_PATH } from '@/lib/auth/role';

export default function AuthCallbackPage() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;

    async function finish() {
      try {
        const { data } = await authClient.getSession();
        if (cancelled) return;
        if (data?.user?.email) {
          router.replace(STAFF_HOME_PATH);
          return;
        }
      } catch {
        // fall through to login
      }
      if (!cancelled) router.replace('/login');
    }

    finish();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <div className="w-8 h-8 rounded-full border-3 border-[var(--color-ink)] border-t-transparent animate-spin" />
      <span className="text-xs font-semibold text-[var(--color-ink-muted)]">
        Completing sign-in…
      </span>
    </div>
  );
}

'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Legacy /clinic/schedule route now redirects directly to the unified
 * /clinic?tab=schedule workspace so all 3 services live in one shell.
 */
export default function ClinicScheduleRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/clinic?tab=schedule');
  }, [router]);

  return null;
}

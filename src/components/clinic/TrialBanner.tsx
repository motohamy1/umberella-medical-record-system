'use client';

import React from 'react';
import { getDictionary, type Locale } from '@/i18n';
import type { TrialStatus } from '@/modules/onboarding/schemas';
import { AlertTriangle, Clock } from 'lucide-react';

export function TrialBanner({
  trial,
  locale,
}: {
  trial: TrialStatus | null;
  locale: Locale;
}) {
  if (!trial) return null;
  const t = getDictionary(locale).onboarding;

  if (trial.isExpired) {
    return (
      <div className="p-3 rounded-xl bg-[var(--color-status-warning-soft)] border border-[var(--color-status-warning)]/30 text-[var(--color-status-warning-ink)] text-xs flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <div>
          <div className="font-bold">{t.trialExpiredTitle}</div>
          <div>{t.trialExpiredBody}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-primary-soft)] text-[var(--color-primary-ink)] text-xs font-bold">
      <Clock className="w-3.5 h-3.5" />
      <span>{t.trialActive.replace('{days}', String(trial.daysRemaining))}</span>
    </div>
  );
}

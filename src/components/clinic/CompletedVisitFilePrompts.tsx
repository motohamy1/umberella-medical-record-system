'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { getDictionary, type Locale } from '@/i18n';
import {
  createPatientFileAction,
  dismissFilePromptAction,
  fetchFilePromptsAction,
} from '@/modules/insights/actions';
import type { CompletedContactPrompt } from '@/modules/insights/service';
import { FolderPlus, ExternalLink, X } from 'lucide-react';

export function CompletedVisitFilePrompts({
  orgId,
  locale,
  refreshKey,
}: {
  orgId: string;
  locale: Locale;
  refreshKey: string;
}) {
  const router = useRouter();
  const [prompts, setPrompts] = useState<CompletedContactPrompt[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const t = getDictionary(locale).insights;

  const refresh = useCallback(async () => {
    if (!orgId) return;
    const res = await fetchFilePromptsAction(orgId);
    if (res.success && res.data) setPrompts(res.data);
  }, [orgId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(timer);
  }, [refresh, refreshKey]);

  const handleCreate = async (p: CompletedContactPrompt, openAfter: boolean) => {
    setIsBusy(true);
    const res = await createPatientFileAction({
      orgId,
      contactId: p.contactId,
      appointmentId: p.appointmentId,
    });
    setIsBusy(false);
    if (res.success && res.data) {
      setFeedback(t.fileCreatedFeedback.replace('{mrn}', res.data.mrn));
      setTimeout(() => setFeedback(null), 3500);
      refresh();
      if (openAfter) {
        router.push(`/clinic/patients/${res.data.patientId}`);
      }
    }
  };

  const handleSkip = async (p: CompletedContactPrompt) => {
    setIsBusy(true);
    await dismissFilePromptAction({ orgId, contactId: p.contactId });
    setIsBusy(false);
    refresh();
  };

  if (prompts.length === 0 && !feedback) return null;

  return (
    <ModuleCard
      title={t.filePromptTitle}
      tone="sage"
      icon={<FolderPlus className="w-4 h-4 stroke-[2]" />}
    >
      <div className="space-y-2 mt-3">
        {feedback && (
          <div className="p-2.5 rounded-[12px] bg-[var(--color-brand-sage-soft)] text-[var(--color-status-success-ink)] text-xs font-bold">
            {feedback}
          </div>
        )}
        {prompts.map((p) => (
          <div
            key={p.contactId}
            className="p-3 rounded-[14px] bg-[var(--color-brand-sage-soft)]/70 shadow-[var(--shadow-border)] flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div>
              <div className="font-bold text-[var(--color-ink)]">
                {t.filePromptQuestion.replace('{name}', p.contactName)}
              </div>
              <div className="text-[11px] text-[var(--color-ink-muted)] font-mono">{p.contactPhone}</div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleCreate(p, false)}
                className="ps-3 pe-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-brand-sage)] text-[var(--color-on-primary)] font-bold inline-flex items-center gap-1.5 active:scale-[0.96] transition-transform duration-150 ease-out cursor-pointer disabled:opacity-50"
              >
                <FolderPlus className="w-3.5 h-3.5 stroke-[2]" /> {t.createFileBtn}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleCreate(p, true)}
                className="ps-3 pe-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] font-bold inline-flex items-center gap-1.5 active:scale-[0.96] transition-transform duration-150 ease-out cursor-pointer disabled:opacity-50"
              >
                <ExternalLink className="w-3.5 h-3.5 stroke-[2]" /> {t.createAndOpenBtn}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleSkip(p)}
                className="px-2.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] shadow-[var(--shadow-control)] text-[var(--color-ink-muted)] font-semibold inline-flex items-center gap-1 active:scale-[0.96] transition-transform duration-150 ease-out cursor-pointer"
              >
                <X className="w-3 h-3 stroke-[2]" /> {t.skipBtn}
              </button>
            </div>
          </div>
        ))}
      </div>
    </ModuleCard>
  );
}

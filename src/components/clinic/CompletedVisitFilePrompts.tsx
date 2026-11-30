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
    refresh();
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
    <ModuleCard title={t.filePromptTitle}>
      <div className="space-y-2 mt-3">
        {feedback && (
          <div className="p-2.5 rounded-xl bg-[var(--color-accent)] text-[var(--color-ink)] text-xs font-bold">
            {feedback}
          </div>
        )}
        {prompts.map((p) => (
          <div
            key={p.contactId}
            className="p-3 rounded-xl bg-[var(--color-primary-soft)]/60 border border-[var(--color-primary-border)] flex flex-wrap items-center justify-between gap-2 text-xs"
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
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <FolderPlus className="w-3.5 h-3.5" /> {t.createFileBtn}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleCreate(p, true)}
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <ExternalLink className="w-3.5 h-3.5" /> {t.createAndOpenBtn}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleSkip(p)}
                className="px-2.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-[var(--color-ink-muted)] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3 h-3" /> {t.skipBtn}
              </button>
            </div>
          </div>
        ))}
      </div>
    </ModuleCard>
  );
}

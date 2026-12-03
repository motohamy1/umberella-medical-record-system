'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { getDictionary, type Locale } from '@/i18n';
import {
  applyDurationSuggestionAction,
  fetchClinicInsightsAction,
  runDueRemindersAction,
} from '@/modules/insights/actions';
import type { ClinicInsightsSnapshot } from '@/modules/insights/service';
import { BellRing, Lightbulb, AlertCircle } from 'lucide-react';

const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function ClinicInsightsCard({
  orgId,
  locale,
}: {
  orgId: string;
  locale: Locale;
}) {
  const [insights, setInsights] = useState<ClinicInsightsSnapshot | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const t = getDictionary(locale).insights;
  const isAr = locale === 'ar';
  const weekdays = isAr ? WEEKDAYS_AR : WEEKDAYS_EN;

  const refresh = useCallback(async () => {
    if (!orgId) return;
    const res = await fetchClinicInsightsAction(orgId);
    if (res.success && res.data) setInsights(res.data);
  }, [orgId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(timer);
  }, [refresh]);

  if (!orgId || !insights) return null;

  return (
    <ModuleCard
      title={t.insightsTitle}
      tone="yellow"
      icon={<Lightbulb className="w-4 h-4 stroke-[2]" />}
    >
      <div className="space-y-4 mt-3 text-xs">
        {notice && (
          <div className="p-2.5 rounded-[12px] bg-[var(--color-brand-lilac)] text-[var(--color-ink)] font-bold">
            {notice}
          </div>
        )}

        {/* Duration Suggestions (explicit consent required) */}
        <div className="space-y-2">
          {insights.durationSuggestions.length === 0 ? (
            <p className="text-[var(--color-ink-muted)]">{t.noDurationSuggestions}</p>
          ) : (
            insights.durationSuggestions.map((s) => (
              <div
                key={s.visitTypeId}
                className="p-2.5 rounded-[14px] bg-[var(--color-surface)] shadow-[var(--shadow-border)] flex flex-wrap items-center justify-between gap-2"
              >
                <span className="text-[var(--color-ink)] inline-flex items-center gap-1.5">
                  <Lightbulb className="w-3.5 h-3.5 text-[var(--color-status-warning-ink)] shrink-0 stroke-[1.75]" />
                  {t.durationSuggestionText
                    .replace('{name}', isAr ? s.nameAr : s.nameEn)
                    .replace('{avg}', String(s.actualAvgMin))
                    .replace('{cfg}', String(s.configuredMin))
                    .replace('{sug}', String(s.suggestedMin))}
                </span>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={async () => {
                    setIsBusy(true);
                    await applyDurationSuggestionAction({
                      orgId,
                      visitTypeId: s.visitTypeId,
                      newDurationMin: s.suggestedMin,
                    });
                    setIsBusy(false);
                    refresh();
                  }}
                  className="px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-brand-yellow)] text-[var(--color-on-primary)] font-bold active:scale-[0.96] transition-transform duration-150 ease-out cursor-pointer"
                >
                  {t.applySuggestionBtn}
                </button>
              </div>
            ))
          )}
        </div>

        {/* Repeat No-Shows + Busiest Days */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-[14px] bg-[var(--color-brand-yellow-soft)]/60 border border-[var(--color-status-warning-border)]/70 space-y-1.5">
            <div className="font-bold text-[var(--color-ink)] flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5 text-[var(--color-status-warning-ink)]" />
              {t.repeatNoShowsTitle}
            </div>
            {insights.repeatNoShows.length === 0 ? (
              <p className="text-[var(--color-ink-muted)]">{t.noRepeatNoShows}</p>
            ) : (
              insights.repeatNoShows.map((c) => (
                <div key={c.contactId} className="flex justify-between">
                  <span>{c.name}</span>
                  <span className="font-mono font-bold text-[var(--color-status-warning-ink)]">
                    {c.noShowCount}/{c.totalCount} ({c.noShowRatePct}%)
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="p-3 rounded-xl bg-[var(--color-brand-teal-soft)]/55 border border-[var(--color-status-info-border)]/70 space-y-1.5">
            <div className="font-bold text-[var(--color-ink)]">{t.busiestDaysTitle}</div>
            <div className="flex flex-wrap gap-1.5">
              {insights.busiestWeekdays.slice(0, 4).map((d) => (
                <span
                  key={d.weekday}
                  className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-border-hairline)] font-semibold"
                >
                  {weekdays[d.weekday]} · {d.count}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Manual / test reminder trigger */}
        <div>
          <button
            type="button"
            disabled={isBusy}
            onClick={async () => {
              setIsBusy(true);
              const res = await runDueRemindersAction(orgId);
              setIsBusy(false);
              if (res.success && res.data) {
                setNotice(t.remindersSentFeedback.replace('{count}', String(res.data.sentCount)));
                setTimeout(() => setNotice(null), 3500);
              }
            }}
            className="px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <BellRing className="w-3.5 h-3.5" />
            {t.runRemindersBtn}
          </button>
        </div>
      </div>
    </ModuleCard>
  );
}

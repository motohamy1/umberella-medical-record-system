'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { getDictionary, type Locale } from '@/i18n';
import {
  decidePendingActionAction,
  fetchAutomationSnapshotAction,
  reportDelayAction,
  requestCancelDayAction,
  toggleRuleAction,
  undoEventAction,
} from '@/modules/automation/actions';
import type { PendingActionRecord, UndoableEventRecord } from '@/modules/automation/disruptions';
import type { ClinicRule } from '@/modules/automation/rulesEngine';
import { AlertTriangle, Check, Clock, RotateCcw, Sliders, X } from 'lucide-react';

export function DisruptionsAndApprovalsPanel({
  orgId,
  branchId,
  providerId,
  dateKey,
  locale,
  onMutated,
}: {
  orgId: string;
  branchId: string;
  providerId: string;
  dateKey: string;
  locale: Locale;
  onMutated: () => void;
}) {
  const [rules, setRules] = useState<ClinicRule[]>([]);
  const [pending, setPending] = useState<PendingActionRecord[]>([]);
  const [events, setEvents] = useState<UndoableEventRecord[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const t = getDictionary(locale).automation;
  const isAr = locale === 'ar';

  const refresh = useCallback(async () => {
    if (!orgId) return;
    const res = await fetchAutomationSnapshotAction(orgId);
    if (res.success && res.data) {
      setRules(res.data.rules);
      setPending(res.data.pendingActions);
      setEvents(res.data.recentEvents);
    }
  }, [orgId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const handleDelay = async (delayMin: number) => {
    if (!orgId || !branchId || !providerId || !dateKey || isBusy) return;
    setIsBusy(true);
    const res = await reportDelayAction({ orgId, branchId, providerId, dateKey, delayMin });
    setIsBusy(false);
    if (res.success && res.data) {
      showNotice(
        t.delayReportedFeedback
          .replace('{min}', String(res.data.delayMin))
          .replace('{count}', String(res.data.notifiedCount))
      );
      refresh();
      onMutated();
    }
  };

  const handleCancelDay = async () => {
    if (!orgId || !branchId || !providerId || !dateKey || isBusy) return;
    setIsBusy(true);
    const res = await requestCancelDayAction({ orgId, branchId, providerId, dateKey });
    setIsBusy(false);
    if (res.success) {
      showNotice(t.cancelRequestedFeedback);
      refresh();
    }
  };

  const handleDecide = async (id: string, decision: 'approved' | 'rejected') => {
    setIsBusy(true);
    await decidePendingActionAction({ orgId, pendingActionId: id, decision });
    setIsBusy(false);
    refresh();
    onMutated();
  };

  const handleUndo = async (eventId: string) => {
    setIsBusy(true);
    await undoEventAction({ orgId, eventId });
    setIsBusy(false);
    refresh();
    onMutated();
  };

  const handleToggleRule = async (rule: ClinicRule) => {
    await toggleRuleAction({ orgId, ruleId: rule.id, enabled: !rule.enabled });
    refresh();
  };

  if (!orgId) return null;

  return (
    <div className="space-y-4">
      {notice && (
        <div className="p-3 rounded-xl bg-[var(--color-accent)] text-[var(--color-ink)] text-xs font-bold">
          {notice}
        </div>
      )}

      {/* Quick Disruptions Bar */}
      <ModuleCard
        title={t.disruptionsTitle}
        tone="coral"
        icon={<AlertTriangle className="w-4 h-4 stroke-[2]" />}
      >
        <div className="flex flex-wrap gap-2 mt-3">
          {[15, 30, 45].map((min) => (
            <button
              key={min}
              type="button"
              disabled={isBusy || !providerId}
              onClick={() => handleDelay(min)}
              className="ps-2.5 pe-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-brand-yellow-soft)] text-[var(--color-status-warning-ink)] shadow-[var(--shadow-border)] text-xs font-bold inline-flex items-center gap-1.5 active:scale-[0.96] transition-transform duration-150 ease-out cursor-pointer disabled:opacity-50"
            >
              <Clock className="w-3.5 h-3.5 stroke-[2]" />
              {min === 15 ? t.reportDelay15 : min === 30 ? t.reportDelay30 : t.reportDelay45}
            </button>
          ))}
          <button
            type="button"
            disabled={isBusy || !providerId}
            onClick={handleCancelDay}
            className="ps-2.5 pe-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-brand-coral-soft)] text-[var(--color-status-critical-ink)] shadow-[var(--shadow-border)] text-xs font-bold inline-flex items-center gap-1.5 active:scale-[0.96] transition-transform duration-150 ease-out cursor-pointer disabled:opacity-50"
          >
            <AlertTriangle className="w-3.5 h-3.5 stroke-[2]" />
            {t.cancelDayBtn}
          </button>
        </div>
      </ModuleCard>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Pending Approvals */}
        <ModuleCard title={`${t.pendingTitle} (${pending.length})`} tone="yellow">
          <div className="space-y-2 mt-3">
            {pending.length === 0 ? (
              <p className="text-xs text-[var(--color-ink-muted)]">{t.noPending}</p>
            ) : (
              pending.map((item) => (
                <div
                  key={item.id}
                  className="p-2.5 rounded-[14px] bg-[var(--color-surface)] shadow-[var(--shadow-border)] space-y-2 text-xs"
                >
                  <div className="font-bold text-[var(--color-ink)]">
                    {isAr ? item.summaryAr : item.summaryEn}
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDecide(item.id, 'approved')}
                      className="ps-2.5 pe-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-brand-sage)] text-[var(--color-on-primary)] font-bold inline-flex items-center gap-1 active:scale-[0.96] transition-transform duration-150 ease-out cursor-pointer"
                    >
                      <Check className="w-3 h-3 stroke-[2]" /> {t.approveBtn}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDecide(item.id, 'rejected')}
                      className="ps-2.5 pe-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-brand-coral-soft)] text-[var(--color-status-critical-ink)] font-bold inline-flex items-center gap-1 active:scale-[0.96] transition-transform duration-150 ease-out cursor-pointer"
                    >
                      <X className="w-3 h-3 stroke-[2]" /> {t.rejectBtn}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </ModuleCard>

        {/* Recent Actions + 10-Min Undo */}
        <ModuleCard title={t.undoTitle} tone="lilac">
          <div className="space-y-2 mt-3">
            {events.length === 0 ? (
              <p className="text-xs text-[var(--color-ink-muted)]">{t.noRecentEvents}</p>
            ) : (
              events.slice(0, 5).map((ev) => (
                <div
                  key={ev.id}
                  className="p-2.5 rounded-[14px] bg-[var(--color-surface)] shadow-[var(--shadow-border)] flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--color-ink)] truncate">
                      {ev.contactName || ev.appointmentId} · {ev.eventType}
                    </div>
                    <div className="text-[11px] text-[var(--color-ink-muted)] truncate">
                      {ev.actor} {ev.toStatus ? `→ ${ev.toStatus}` : ''}
                    </div>
                  </div>
                  {ev.canUndo && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleUndo(ev.id)}
                      className="ps-2.5 pe-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 active:scale-[0.96] transition-transform duration-150 ease-out cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3 stroke-[2]" /> {t.undoBtn}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </ModuleCard>

        {/* Active Rules */}
        <ModuleCard title={t.rulesTitle} tone="teal">
          <div className="space-y-2 mt-3">
            {rules.map((r) => (
              <label
                key={r.id}
                className="p-2.5 rounded-[14px] bg-[var(--color-surface)] shadow-[var(--shadow-border)] flex items-start gap-2 text-xs cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={r.enabled}
                  onChange={() => handleToggleRule(r)}
                  className="mt-0.5"
                />
                <span className="text-[var(--color-ink)] flex-1">
                  <Sliders className="inline w-3 h-3 me-1 text-[var(--color-primary-ink)]" />
                  {isAr ? r.labelAr : r.labelEn}
                </span>
              </label>
            ))}
          </div>
        </ModuleCard>
      </div>
    </div>
  );
}

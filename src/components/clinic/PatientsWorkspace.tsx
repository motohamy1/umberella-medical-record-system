'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { EmptyState } from '@/components/state/EmptyState';
import { PatientFolderCard } from '@/components/cards/PatientFolderCard';
import { getDictionary, type Locale } from '@/i18n';
import type { ClinicStats, Patient } from '@/data/types';
import {
  createPatientFileAction,
  dismissFilePromptAction,
  fetchFilePromptsAction,
} from '@/modules/insights/actions';
import type { CompletedContactPrompt } from '@/modules/insights/service';
import { AlertTriangle, ArrowUpRight, CheckCircle2, FolderPlus, Plus, Search, Users } from 'lucide-react';

export interface PatientsWorkspaceProps {
  locale: Locale;
  orgId?: string;
  patients: Patient[];
  stats: ClinicStats;
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  activeFilter: 'recent' | 'today' | 'needsAttention' | 'critical';
  onFilterChange: (filter: 'recent' | 'today' | 'needsAttention' | 'critical') => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onLoadMore: () => void;
  onOpenAddPatient: () => void;
  onDeletePatient: (patientId: string) => void;
  onRefreshPatients?: () => void;
}

export function PatientsWorkspace({
  locale,
  orgId,
  patients,
  stats,
  isLoading,
  isLoadingMore,
  hasMore,
  activeFilter,
  onFilterChange,
  searchQuery,
  onSearchChange,
  onLoadMore,
  onOpenAddPatient,
  onDeletePatient,
  onRefreshPatients,
}: PatientsWorkspaceProps) {
  const router = useRouter();
  const dict = getDictionary(locale);
  const [filePrompts, setFilePrompts] = useState<CompletedContactPrompt[]>([]);
  const [creatingPromptId, setCreatingPromptId] = useState<string | null>(null);

  useEffect(() => {
    if (!orgId) return;
    fetchFilePromptsAction(orgId)
      .then((res) => {
        if (res.success && res.data) setFilePrompts(res.data);
      })
      .catch(() => {});
  }, [orgId]);

  const needsAttentionPatients = patients.filter(
    (p) => p.status === 'Needs review' || p.status === 'Critical'
  );

  return (
    <div className="space-y-5">
      {/* ── COMPACT TOP BAR: Search, Filters, Stats & Add Patient ── */}
      <div className="rounded-[var(--radius-card)] bg-[var(--color-surface-raised)] shadow-[var(--shadow-raised)] p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Search + Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="flex items-center gap-2 px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-[var(--color-ink)] text-xs shadow-[var(--shadow-control)] focus-within:ring-2 focus-within:ring-[var(--color-primary)] transition-shadow duration-150 ease-out w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[var(--color-ink-muted)] shrink-0 stroke-[1.75]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={dict.common.searchPlaceholder}
              className="bg-transparent border-none outline-none text-xs w-full text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]"
              aria-label={dict.common.searchPlaceholder}
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none" role="tablist">
            {[
              {
                id: 'recent',
                label: dict.filters.recent,
                activeClass: 'bg-[var(--color-brand-teal)] text-[var(--color-on-primary)] shadow-[var(--shadow-control)]',
              },
              {
                id: 'today',
                label: dict.filters.today,
                activeClass: 'bg-[var(--color-brand-yellow)] text-[var(--color-on-primary)] shadow-[var(--shadow-control)]',
              },
              {
                id: 'needsAttention',
                label: dict.filters.needsAttention,
                activeClass: 'bg-[var(--color-brand-lilac)] text-[var(--color-ink)] shadow-[var(--shadow-control)]',
              },
              {
                id: 'critical',
                label: dict.filters.critical,
                activeClass: 'bg-[var(--color-brand-coral)] text-[var(--color-on-primary)] shadow-[var(--shadow-control)]',
              },
            ].map((f) => {
              const isSelected = activeFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => onFilterChange(f.id as typeof activeFilter)}
                  className={clsx(
                    'px-3.5 py-1.5 rounded-[var(--radius-pill)] text-xs font-bold transition-[transform,background-color,color,box-shadow] duration-150 ease-out active:scale-[0.96] whitespace-nowrap cursor-pointer',
                    isSelected
                      ? f.activeClass
                      : 'bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-white)]'
                  )}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact Stats Pills + Add Patient */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-1.5 ps-2 pe-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-brand-teal-soft)] text-xs">
            <span className="w-5 h-5 rounded-full bg-[var(--color-brand-teal)] text-[var(--color-on-primary)] flex items-center justify-center shrink-0">
              <Users className="w-3 h-3 stroke-[2]" />
            </span>
            <span className="text-[var(--color-primary-ink)] font-semibold">{dict.common.totalPatients}:</span>
            <span className="font-mono font-bold tabular-nums text-[var(--color-ink)]">{stats.totalPatients}</span>
          </div>

          <div className="inline-flex items-center gap-1.5 ps-2 pe-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-brand-sage-soft)] text-xs">
            <span className="w-5 h-5 rounded-full bg-[var(--color-brand-sage)] text-[var(--color-on-primary)] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-3 h-3 stroke-[2]" />
            </span>
            <span className="text-[var(--color-status-success-ink)] font-semibold">{dict.common.completedToday}:</span>
            <span className="font-mono font-bold tabular-nums text-[var(--color-ink)]">{stats.completedToday}</span>
          </div>

          <button
            type="button"
            onClick={onOpenAddPatient}
            className="inline-flex items-center gap-1.5 ps-3 pe-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] font-bold text-xs shadow-[var(--shadow-control)] hover:bg-[var(--color-primary-hover)] active:scale-[0.96] transition-[transform,background-color] duration-150 ease-out cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{dict.common.addPatient}</span>
          </button>
        </div>
      </div>

      {/* ── QUIET COMPLETED-VISIT NEW FILE PROMPTS ── */}
      {orgId && filePrompts.length > 0 && (
        <div className="rounded-[18px] bg-[var(--color-primary-soft)] border border-[var(--color-primary-border)] p-3.5 space-y-2">
          <div className="text-xs font-bold text-[var(--color-primary-ink)] flex items-center gap-1.5">
            <FolderPlus className="w-4 h-4" />
            <span>
              {locale === 'ar'
                ? `${filePrompts.length} زيارات مكتملة تحتاج لفتح ملف مريض جديد`
                : `${filePrompts.length} completed visits need a new digital patient folder`}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {filePrompts.slice(0, 4).map((pr) => (
              <div
                key={pr.contactId}
                className="px-3 py-1.5 rounded-[12px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] flex items-center gap-2 text-xs"
              >
                <span className="font-bold text-[var(--color-ink)]">{pr.contactName}</span>
                <button
                  type="button"
                  disabled={creatingPromptId === pr.contactId}
                  onClick={async () => {
                    setCreatingPromptId(pr.contactId);
                    const res = await createPatientFileAction({
                      orgId,
                      contactId: pr.contactId,
                      appointmentId: pr.appointmentId,
                    });
                    setCreatingPromptId(null);
                    if (res.success && res.data) {
                      setFilePrompts((prev) => prev.filter((x) => x.contactId !== pr.contactId));
                      onRefreshPatients?.();
                      router.push(`/clinic/patients/${res.data.patientId}`);
                    }
                  }}
                  className="px-2.5 py-1 rounded-[8px] bg-[var(--color-primary)] text-[var(--color-on-primary)] font-bold cursor-pointer"
                >
                  {locale === 'ar' ? 'فتح ملف' : 'Create File'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await dismissFilePromptAction({ orgId, contactId: pr.contactId });
                    setFilePrompts((prev) => prev.filter((x) => x.contactId !== pr.contactId));
                  }}
                  className="text-[11px] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer"
                >
                  {locale === 'ar' ? 'تجاهل' : 'Dismiss'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── COMPACT NEEDS ATTENTION STRIP (Small Cards) ── */}
      {needsAttentionPatients.length > 0 && (
        <section
          aria-label={dict.screens.needsAttention}
          className="relative overflow-hidden rounded-[var(--radius-card)] bg-[var(--color-surface-raised)] shadow-[var(--shadow-raised)] px-4 py-3.5 space-y-2.5"
        >
          <span aria-hidden="true" className="absolute top-0 inset-x-0 h-[3px] bg-[var(--color-brand-coral)]" />
          <div className="flex items-center justify-between">
            <div className="inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[var(--color-status-critical-ink)] stroke-[2]" />
              <h2 className="text-xs font-bold text-[var(--color-ink)]">{dict.screens.needsAttention}</h2>
              <span className="px-2 py-0.5 rounded-full bg-[var(--color-brand-coral)] text-[var(--color-on-primary)] font-mono text-[10px] font-bold tabular-nums">
                {needsAttentionPatients.length}
              </span>
            </div>
          </div>

          <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1 scrollbar-none">
            {needsAttentionPatients.map((p) => {
              const isCritical = p.status === 'Critical';
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => router.push(`/clinic/patients/${p.id}`)}
                  className={clsx(
                    'shrink-0 w-56 text-start p-2.5 rounded-[14px] shadow-[var(--shadow-border)] hover:shadow-[var(--shadow-border-hover)] active:scale-[0.96] transition-[transform,box-shadow] duration-150 ease-out cursor-pointer flex items-start justify-between gap-2',
                    isCritical
                      ? 'bg-[var(--color-brand-coral-soft)]'
                      : 'bg-[var(--color-brand-yellow-soft)]'
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={clsx(
                          'w-2 h-2 rounded-full shrink-0',
                          isCritical ? 'bg-[var(--color-brand-coral)]' : 'bg-[var(--color-brand-yellow)]'
                        )}
                      />
                      <span className="font-bold text-xs text-[var(--color-ink)] truncate">{p.name}</span>
                    </div>
                    <span className="text-[10.5px] text-[var(--color-ink-secondary)] block truncate mt-0.5">
                      {p.primaryConcern}
                    </span>
                  </div>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[var(--color-ink-muted)] shrink-0 mt-0.5 stroke-[2]" />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* ── FULL-WIDTH 3D PATIENT FOLDERS CANVAS ── */}
      <section
        aria-label={dict.screens.patients}
        className="rounded-[var(--radius-card)] bg-[var(--color-surface-raised)] shadow-[var(--shadow-raised)] p-4 sm:p-6 min-h-[540px]"
      >
        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8 py-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex flex-col items-center gap-3 animate-pulse">
                <div className="w-[244px] h-[200px] rounded-[var(--radius-card)] bg-[var(--color-surface)] border border-[var(--color-border-grid)]" />
                <div className="w-[220px] h-7 rounded-full bg-[var(--color-surface)]" />
              </div>
            ))}
          </div>
        ) : patients.length === 0 ? (
          <EmptyState
            title={dict.states.noPatients}
            description={
              locale === 'ar'
                ? 'لا توجد ملفات مرضى مطابقة للفلتر الحالي'
                : 'No patient records match the current filter'
            }
            actionLabel={dict.common.addPatient}
            onAction={onOpenAddPatient}
          />
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-8 pt-3 pb-6 justify-items-center">
              {patients.map((p, idx) => (
                <PatientFolderCard
                  key={p.id}
                  patient={p}
                  colorIndex={idx}
                  locale={locale}
                  onOpenWorkspace={(id) => router.push(`/clinic/patients/${id}`)}
                  onDeletePatient={onDeletePatient}
                />
              ))}
            </div>

            {hasMore && (
              <div className="pt-4 pb-2 flex justify-center">
                <button
                  type="button"
                  onClick={onLoadMore}
                  disabled={isLoadingMore}
                  className="px-6 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] hover:bg-[var(--color-white)] border border-[var(--color-border-hairline)] font-bold text-xs text-[var(--color-ink)] shadow-2xs transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isLoadingMore ? dict.common.loading : dict.common.loadMore}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

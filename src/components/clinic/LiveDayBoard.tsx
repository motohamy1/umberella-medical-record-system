'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AppFrame } from '@/components/primitives/AppFrame';
import { NotchHeader } from '@/components/primitives/NotchHeader';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { LoadingSkeleton } from '@/components/state/LoadingSkeleton';
import { getDictionary, type Locale } from '@/i18n';
import { applyDocumentLocale, getClientLocale, setClientLocale } from '@/i18n/client';
import { formatCairoTime, getCairoDateKey } from '@/lib/timezone';
import { fetchClinicConfigAction } from '@/modules/config/actions';
import type { ClinicConfigurationSnapshot } from '@/modules/config/repository';
import {
  bookAppointmentAction,
  fetchDayBoardAction,
  findAvailabilityAction,
  transitionAppointmentAction,
} from '@/modules/scheduling/actions';
import type {
  AvailabilityResponse,
  BookAppointmentResult,
  BoardAppointment,
  DayBoardSnapshot,
  SerializedOption,
} from '@/modules/scheduling/repository';
import { STATUS_TRANSITIONS } from '@/modules/scheduling/transitions';
import type { AppointmentStatus, BookingReason } from '@/modules/scheduling/types';
import { DisruptionsAndApprovalsPanel } from './DisruptionsAndApprovalsPanel';
import { CompletedVisitFilePrompts } from './CompletedVisitFilePrompts';
import { ClinicAIAssistantCard } from './ClinicAIAssistantCard';
import { TrialBanner } from './TrialBanner';
import { computeTrialStatus } from '@/modules/onboarding/schemas';
import { AlertTriangle, CalendarPlus, Check, CheckCircle2, Clock, Radio, Stethoscope, Users, Zap } from 'lucide-react';

const POLL_MS = 20000;

const STATUS_TONE: Record<AppointmentStatus, string> = {
  booked: 'bg-[var(--color-surface)] text-[var(--color-ink)]',
  arrived: 'bg-[var(--color-brand-teal-soft)] text-[var(--color-primary-ink)]',
  waiting: 'bg-[var(--color-brand-yellow-soft)] text-[var(--color-status-warning-ink)]',
  in_visit: 'bg-[var(--color-brand-lilac)] text-[var(--color-ink)]',
  completed: 'bg-[var(--color-brand-sage-soft)] text-[var(--color-status-success-ink)]',
  no_show: 'bg-[var(--color-brand-coral-soft)] text-[var(--color-status-critical-ink)]',
  cancelled: 'bg-[var(--color-brand-coral-soft)] text-[var(--color-status-critical-ink)]',
};

export function LiveDayBoard({
  embedded = false,
  externalLocale,
}: {
  embedded?: boolean;
  externalLocale?: Locale;
} = {}) {
  const [internalLocale, setLocale] = useState<Locale>('ar');
  const locale = externalLocale ?? internalLocale;
  const [config, setConfig] = useState<ClinicConfigurationSnapshot | null>(null);
  const [orgId, setOrgId] = useState<string | undefined>(undefined);
  const [branchId, setBranchId] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [dateKey, setDateKey] = useState('');
  const [board, setBoard] = useState<DayBoardSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    providerId: '',
    visitTypeId: '',
    contactName: '',
    contactPhone: '',
    isUrgent: false,
  });
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null);
  const [lastAttempt, setLastAttempt] = useState<string | null>(null);
  const [bookingResult, setBookingResult] = useState<BookAppointmentResult | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const dict = getDictionary(locale);
  const t = dict.board;
  const isAr = locale === 'ar';

  useEffect(() => {
    const saved = getClientLocale();
    setLocale(saved);
    applyDocumentLocale(saved);
    setDateKey((prev) => prev || getCairoDateKey());
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchClinicConfigAction(orgId).then((res) => {
      if (cancelled || !res.success || !res.data) return;
      const data = res.data;
      setConfig(data);
      setBranchId((prev) => (data.branches.some((b) => b.id === prev) ? prev : data.branches[0]?.id || ''));
      setForm((prev) => ({
        ...prev,
        providerId: data.providers.some((p) => p.id === prev.providerId) ? prev.providerId : data.providers[0]?.id || '',
        visitTypeId: '',
      }));
      setProviderFilter('');
      setAvailability(null);
      setBookingResult(null);
    });
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  const activeOrgId = config?.organization.id || '';

  const refreshBoard = useCallback(async () => {
    if (!activeOrgId || !branchId || !dateKey) return;
    const res = await fetchDayBoardAction({
      orgId: activeOrgId,
      branchId,
      dateKey,
      providerId: providerFilter || null,
    });
    if (res.success && res.data) {
      setBoard(res.data);
      setError(null);
    } else if (res.error) {
      setError(res.error);
    }
  }, [activeOrgId, branchId, dateKey, providerFilter]);

  useEffect(() => {
    refreshBoard();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refreshBoard();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [refreshBoard]);

  const reasonText = (reason: BookingReason): string => {
    const map: Record<BookingReason, string> = {
      past: t.reasonPast,
      too_far: t.reasonTooFar,
      no_hours: t.reasonNoHours,
      day_off: t.reasonDayOff,
      slot_unavailable: t.reasonSlotUnavailable,
      over_capacity: t.reasonOverCapacity,
      min_notice: t.reasonMinNotice,
      duplicate_contact: t.reasonDuplicate,
      slot_taken: t.reasonSlotTaken,
    };
    return map[reason];
  };

  const errorText = (code: string | undefined): string => {
    if (code === 'INVALID_PHONE') return t.errInvalidPhone;
    if (code === 'INVALID_NAME') return t.errInvalidName;
    if (code === 'UNAUTHORIZED') return t.errUnauthorized;
    return t.errGeneric;
  };

  const providerName = (id: string) => {
    const p = config?.providers.find((x) => x.id === id);
    return p ? (isAr ? p.displayNameAr : p.displayNameEn) : id;
  };

  const timeLabel = (iso: string) => formatCairoTime(iso, locale);

  const optionLabel = (o: SerializedOption) => {
    if (o.mode === 'queue') return `${t.modeQueue} · ${o.remaining}`;
    if (o.mode === 'waves') return `${t.modeWaves} ${timeLabel(o.startAt)}`;
    return timeLabel(o.startAt);
  };

  const loadAvailability = async () => {
    if (!activeOrgId || !branchId || !form.providerId) return;
    setIsBusy(true);
    setBookingResult(null);
    setError(null);
    const res = await findAvailabilityAction({
      orgId: activeOrgId,
      providerId: form.providerId,
      branchId,
      dateKey,
      visitTypeId: form.visitTypeId || null,
      isUrgent: form.isUrgent,
    });
    setIsBusy(false);
    if (res.success && res.data) setAvailability(res.data);
    else setError(errorText(res.error));
  };

  const submitBooking = async (startAt: string, override = false) => {
    setIsBusy(true);
    setError(null);
    setLastAttempt(startAt);
    const res = await bookAppointmentAction({
      orgId: activeOrgId,
      providerId: form.providerId,
      branchId,
      visitTypeId: form.visitTypeId || null,
      startAt,
      contactName: form.contactName,
      contactPhone: form.contactPhone,
      isUrgent: form.isUrgent,
      override,
    });
    setIsBusy(false);
    if (!res.success || !res.data) {
      setError(errorText(res.error));
      return;
    }
    setBookingResult(res.data);
    if (res.data.created) {
      setAvailability(null);
      setForm((prev) => ({ ...prev, contactName: '', contactPhone: '' }));
    } else {
      await loadAvailability();
    }
    refreshBoard();
  };

  const changeStatus = async (appt: BoardAppointment, to: AppointmentStatus) => {
    setBoard((prev) =>
      prev
        ? { ...prev, appointments: prev.appointments.map((a) => (a.id === appt.id ? { ...a, status: to } : a)) }
        : prev
    );
    const res = await transitionAppointmentAction({ orgId: activeOrgId, appointmentId: appt.id, to });
    if (!res.success) setError(errorText(res.error));
    refreshBoard();
  };

  const statusLabel: Record<AppointmentStatus, string> = {
    booked: t.statusBooked,
    arrived: t.statusArrived,
    waiting: t.statusWaiting,
    in_visit: t.statusInVisit,
    completed: t.statusCompleted,
    no_show: t.statusNoShow,
    cancelled: t.statusCancelled,
  };

  const actionLabel: Partial<Record<AppointmentStatus, string>> = {
    arrived: t.actArrive,
    waiting: t.actWaiting,
    in_visit: t.actStart,
    completed: t.actComplete,
    no_show: t.actNoShow,
    cancelled: t.actCancel,
    booked: t.actUndo,
  };

  const grouped = useMemo(() => {
    const map = new Map<string, BoardAppointment[]>();
    for (const a of board?.appointments ?? []) {
      const list = map.get(a.providerId) ?? [];
      list.push(a);
      map.set(a.providerId, list);
    }
    return Array.from(map.entries());
  }, [board]);

  const completedAppointmentsKey = useMemo(() => {
    return (board?.appointments ?? [])
      .filter((a) => a.status === 'completed')
      .map((a) => a.id)
      .sort()
      .join(',');
  }, [board?.appointments]);

  const boardMetrics = useMemo(() => {
    const list = board?.appointments ?? [];
    return {
      total: list.length,
      waiting: list.filter((a) => a.status === 'waiting' || a.status === 'arrived').length,
      inVisit: list.filter((a) => a.status === 'in_visit').length,
      completed: list.filter((a) => a.status === 'completed').length,
      attention: list.filter((a) => a.isUrgent || a.status === 'no_show').length,
    };
  }, [board?.appointments]);

  const branchProviders = config?.providers.filter((p) => p.branchIds.includes(branchId)) ?? [];
  const formProviders = branchProviders.length > 0 ? branchProviders : config?.providers ?? [];
  const visitTypeOptions = config?.visitTypes.filter((v) => !v.providerId || v.providerId === form.providerId) ?? [];

  const toggleLocale = () => {
    const next: Locale = isAr ? 'en' : 'ar';
    setLocale(next);
    setClientLocale(next);
  };

  const input =
    'w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs text-[var(--color-ink)]';

  const trial = useMemo(
    () => (config ? computeTrialStatus(config.organization.trialEndsAt) : null),
    [config]
  );

  const content = (
    <div className="space-y-4">
      {!embedded && trial?.isExpired && <TrialBanner trial={trial} locale={locale} />}
          <div className="flex flex-wrap items-center gap-2">
            {config && config.availableOrganizations.length > 1 ? (
              <select
                aria-label="Organization"
                value={activeOrgId}
                onChange={(e) => setOrgId(e.target.value)}
                className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] text-xs font-bold shadow-[var(--shadow-control)]"
              >
                {config.availableOrganizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            ) : config ? (
              <span className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] text-xs font-bold text-[var(--color-ink)] shadow-[var(--shadow-control)]">
                {config.organization.name}
              </span>
            ) : null}

            {config && config.branches.length > 1 ? (
              <select
                aria-label={t.branch}
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] text-xs font-bold shadow-[var(--shadow-control)]"
              >
                {config.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {isAr ? b.nameAr : b.nameEn}
                  </option>
                ))}
              </select>
            ) : config?.branches[0] ? (
              <span className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface-raised)] text-xs font-semibold text-[var(--color-ink-muted)] shadow-[var(--shadow-control)]">
                {isAr ? config.branches[0].nameAr : config.branches[0].nameEn}
              </span>
            ) : null}

            {formProviders.length > 1 && (
              <select
                aria-label={t.provider}
                value={providerFilter}
                onChange={(e) => setProviderFilter(e.target.value)}
                className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] text-xs font-bold shadow-[var(--shadow-control)]"
              >
                <option value="">{t.allProviders}</option>
                {formProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {isAr ? p.displayNameAr : p.displayNameEn}
                  </option>
                ))}
              </select>
            )}

            <input
              type="date"
              aria-label={t.date}
              value={dateKey}
              onChange={(e) => {
                setDateKey(e.target.value);
                setAvailability(null);
              }}
              className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] text-xs font-bold shadow-[var(--shadow-control)]"
            />
            {board && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-brand-sage-soft)] text-[11px] font-bold text-[var(--color-status-success-ink)]">
                <Radio className="w-3.5 h-3.5 stroke-[2]" />
                {t.liveUpdated.replace('{time}', timeLabel(board.generatedAt))}
              </span>
            )}
          </div>

          {/* 5-Color Bento KPI Summary Strip */}
          {board && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[
                {
                  label: isAr ? 'إجمالي اليوم' : 'Total Today',
                  value: boardMetrics.total,
                  icon: <Users className="w-4 h-4 stroke-[2]" />,
                  bg: 'bg-[var(--color-brand-teal-soft)]',
                  badge: 'bg-[var(--color-brand-teal)] text-[var(--color-on-primary)]',
                },
                {
                  label: t.statusWaiting,
                  value: boardMetrics.waiting,
                  icon: <Clock className="w-4 h-4 stroke-[2]" />,
                  bg: 'bg-[var(--color-brand-yellow-soft)]',
                  badge: 'bg-[var(--color-brand-yellow)] text-[var(--color-on-primary)]',
                },
                {
                  label: t.statusInVisit,
                  value: boardMetrics.inVisit,
                  icon: <Stethoscope className="w-4 h-4 stroke-[2]" />,
                  bg: 'bg-[var(--color-brand-lilac)]/55',
                  badge: 'bg-[var(--color-brand-lilac)] text-[var(--color-ink)]',
                },
                {
                  label: t.statusCompleted,
                  value: boardMetrics.completed,
                  icon: <CheckCircle2 className="w-4 h-4 stroke-[2]" />,
                  bg: 'bg-[var(--color-brand-sage-soft)]',
                  badge: 'bg-[var(--color-brand-sage)] text-[var(--color-on-primary)]',
                },
                {
                  label: isAr ? 'حالات عاجلة / غياب' : 'Urgent / No-Show',
                  value: boardMetrics.attention,
                  icon: <AlertTriangle className="w-4 h-4 stroke-[2]" />,
                  bg: 'bg-[var(--color-brand-coral-soft)]',
                  badge: 'bg-[var(--color-brand-coral)] text-[var(--color-on-primary)]',
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-[18px] p-2.5 bg-[var(--color-surface-raised)] shadow-[var(--shadow-border)] flex items-center gap-2.5"
                >
                  <span className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${kpi.badge}`}>
                    {kpi.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="text-base font-bold leading-tight text-[var(--color-ink)] tabular-nums">
                      {kpi.value}
                    </div>
                    <div className="text-[11px] font-semibold text-[var(--color-ink-muted)] truncate">
                      {kpi.label}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] text-xs font-semibold">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 space-y-4">
              {config && config.branches.length === 0 ? (
                <ModuleCard title={t.pageTitle}>
                  <div className="mt-3 space-y-3 text-xs text-[var(--color-ink-muted)]">
                    <p>
                      {isAr
                        ? 'لم يتم إعداد فروع أو أطباء لهذه العيادة بعد. أكمل إعداد العيادة للبدء في الحجز وتشغيل البوت.'
                        : 'No branches or providers are configured for this clinic yet. Complete clinic setup to start booking and testing the bot.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Link
                        href="/onboarding"
                        className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold"
                      >
                        {dict.onboarding.pageTitle}
                      </Link>
                      <Link
                        href="/clinic/settings"
                        className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)]"
                      >
                        {dict.settings.pageTitle}
                      </Link>
                    </div>
                  </div>
                </ModuleCard>
              ) : !board ? (
                <LoadingSkeleton />
              ) : grouped.length === 0 ? (
                <ModuleCard title={t.pageTitle}>
                  <p className="text-xs text-[var(--color-ink-muted)] mt-3">{t.empty}</p>
                </ModuleCard>
              ) : (
                grouped.map(([providerId, list]) => {
                  const delay = board.sessions.find((s) => s.providerId === providerId)?.delayMin ?? 0;
                  return (
                    <ModuleCard
                      key={providerId}
                      title={providerName(providerId)}
                      tone="teal"
                      icon={<Users className="w-4 h-4 stroke-[2]" />}
                    >
                      {delay > 0 && (
                        <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning-ink)] text-xs font-bold">
                          <Clock className="w-3.5 h-3.5 stroke-[2]" />
                          {t.delayBadge.replace('{min}', String(delay))}
                        </div>
                      )}
                      <div className="space-y-2 mt-3">
                        {list.map((a) => (
                          <div
                            key={a.id}
                            className="p-3 rounded-[14px] bg-[var(--color-surface)] shadow-[var(--shadow-border)] flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="text-sm font-bold font-mono tabular-nums text-[var(--color-ink)] w-16 shrink-0">
                                {a.bookingMode === 'queue' && a.queueNumber
                                  ? `#${a.queueNumber}`
                                  : timeLabel(a.startAt)}
                              </div>
                              <div className="min-w-0">
                                <div className="text-sm font-bold text-[var(--color-ink)] truncate">
                                  {a.contactName || '—'}
                                  {a.isUrgent && <Zap className="inline w-3.5 h-3.5 ms-1 text-[var(--color-status-critical-ink)]" />}
                                </div>
                                <div className="text-[11px] text-[var(--color-ink-muted)] truncate">
                                  <span style={{ color: a.visitTypeColor ?? undefined }}>●</span>{' '}
                                  {(isAr ? a.visitTypeNameAr : a.visitTypeNameEn) ?? '—'} · {a.contactPhone} ·{' '}
                                  {t.expected} {timeLabel(a.expectedStartAt)}
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {a.confirmationState === 'pending_approval' && (
                                <span className="px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning-ink)] text-[10px] font-bold">
                                  {t.pendingBadge}
                                </span>
                              )}
                              <span className={`px-2.5 py-0.5 rounded-[var(--radius-pill)] text-[11px] font-bold ${STATUS_TONE[a.status]}`}>
                                {statusLabel[a.status]}
                              </span>
                              {STATUS_TRANSITIONS[a.status].map((next) => (
                                <button
                                  key={next}
                                  type="button"
                                  onClick={() => changeStatus(a, next)}
                                  className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-white)] shadow-[var(--shadow-control)] text-[11px] font-semibold text-[var(--color-ink)] cursor-pointer hover:bg-[var(--color-surface)] active:scale-[0.96] transition-[transform,background-color] duration-150 ease-out"
                                >
                                  {actionLabel[next]}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </ModuleCard>
                  );
                })
              )}
            </div>

            <div className="space-y-4">
              {activeOrgId && (
                <ClinicAIAssistantCard
                  orgId={activeOrgId}
                  locale={locale}
                  autonomyLevel={config?.automationSettings.botAutonomyLevel ?? 2}
                  onBoardMutated={refreshBoard}
                />
              )}

              <ModuleCard
                title={t.newBooking}
                tone="yellow"
                icon={<CalendarPlus className="w-4 h-4 stroke-[2]" />}
              >
                <div className="space-y-3 mt-3">
                  {formProviders.length > 1 ? (
                    <select
                      value={form.providerId}
                      onChange={(e) => {
                        setForm({ ...form, providerId: e.target.value, visitTypeId: '' });
                        setAvailability(null);
                      }}
                      className={input}
                    >
                      {formProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {isAr ? p.displayNameAr : p.displayNameEn}
                        </option>
                      ))}
                    </select>
                  ) : formProviders[0] ? (
                    <div className="px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)]">
                      {isAr ? formProviders[0].displayNameAr : formProviders[0].displayNameEn}
                    </div>
                  ) : null}
                <select
                  value={form.visitTypeId}
                  onChange={(e) => {
                    setForm({ ...form, visitTypeId: e.target.value });
                    setAvailability(null);
                  }}
                  className={input}
                >
                  <option value="">{t.visitTypeAuto}</option>
                  {visitTypeOptions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {isAr ? v.nameAr : v.nameEn} · {v.durationMin}m
                    </option>
                  ))}
                </select>
                <input
                  placeholder={t.contactName}
                  value={form.contactName}
                  onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                  className={input}
                />
                <input
                  dir="ltr"
                  inputMode="tel"
                  placeholder={t.contactPhone}
                  value={form.contactPhone}
                  onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                  className={input}
                />
                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={form.isUrgent}
                    onChange={(e) => {
                      setForm({ ...form, isUrgent: e.target.checked });
                      setAvailability(null);
                    }}
                  />
                  {t.urgent}
                </label>
                <button
                  type="button"
                  disabled={isBusy || !form.providerId}
                  onClick={loadAvailability}
                  className="w-full px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {t.findSlots}
                </button>

                {availability && (
                  <div className="space-y-2">
                    {availability.options.length === 0 ? (
                      <p className="text-xs text-[var(--color-ink-muted)]">
                        {t.noSlots}
                        {availability.blockedReason ? ` ${reasonText(availability.blockedReason)}` : ''}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {availability.options.map((o) => (
                          <button
                            key={`${o.blockId}-${o.startAt}`}
                            type="button"
                            disabled={isBusy || !form.contactName || !form.contactPhone}
                            onClick={() => submitBooking(o.startAt)}
                            className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-xs font-bold font-mono text-[var(--color-ink)] cursor-pointer hover:bg-[var(--color-accent)] disabled:opacity-40"
                          >
                            {optionLabel(o)}
                          </button>
                        ))}
                      </div>
                    )}
                    {availability.alternatives.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold text-[var(--color-ink-muted)]">{t.alternativesTitle}</div>
                        <div className="flex flex-wrap gap-1.5">
                          {availability.alternatives.map((o) => (
                            <span
                              key={`${o.blockId}-${o.startAt}`}
                              className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-semibold text-[var(--color-ink)]"
                            >
                              {o.dateKey} · {optionLabel(o)}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {bookingResult?.created && (
                  <div className="p-3 rounded-xl bg-[var(--color-accent)] text-[var(--color-ink)] text-xs font-bold flex items-center gap-2">
                    <Check className="w-4 h-4" />
                    {t.bookedOk}
                    {bookingResult.queueNumber ? ` · ${t.queueNo.replace('{n}', String(bookingResult.queueNumber))}` : ''}
                  </div>
                )}

                {bookingResult && !bookingResult.created && (
                  <div className="p-3 rounded-xl bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning-ink)] text-xs space-y-2">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" />
                      {bookingResult.needsOverride ? t.pendingTitle : t.noSlots}
                    </div>
                    <ul className="list-disc ps-4 space-y-0.5">
                      {bookingResult.reasons.map((r) => (
                        <li key={r}>{reasonText(r)}</li>
                      ))}
                    </ul>
                    {bookingResult.needsOverride && lastAttempt && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => submitBooking(lastAttempt, true)}
                        className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {t.bookAnyway}
                      </button>
                    )}
                  </div>
                )}
              </div>
              </ModuleCard>
            </div>
          </div>

          <CompletedVisitFilePrompts
            orgId={activeOrgId}
            locale={locale}
            refreshKey={completedAppointmentsKey}
          />

          <DisruptionsAndApprovalsPanel
            orgId={activeOrgId}
            branchId={branchId}
            providerId={providerFilter || form.providerId}
            dateKey={dateKey}
            locale={locale}
            onMutated={refreshBoard}
          />
    </div>
  );

  if (embedded) return content;

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="w-full min-h-[100dvh] flex flex-col">
      <AppFrame>
        <NotchHeader
          title={t.pageTitle}
          controls={
            <div className="flex flex-wrap items-center gap-2">
              {trial && !trial.isExpired && <TrialBanner trial={trial} locale={locale} />}
              <button
                type="button"
                onClick={toggleLocale}
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-bold text-[var(--color-ink)] cursor-pointer"
              >
                {isAr ? 'EN' : 'عربي'}
              </button>
              <Link
                href="/clinic"
                className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold"
              >
                {t.backToClinic}
              </Link>
            </div>
          }
        />
        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">{content}</main>
      </AppFrame>
    </div>
  );
}

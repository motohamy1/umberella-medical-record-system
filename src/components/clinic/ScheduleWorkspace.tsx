'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { VerticalDayTimeline } from '@/components/registration/VerticalDayTimeline';
import {
  CustomSelect,
  FieldGroup,
  SlideOverDrawer,
  TextInput,
} from '@/components/primitives/FormControls';
import { LoadingSkeleton } from '@/components/state/LoadingSkeleton';
import { fetchClinicConfigAction } from '@/modules/config/actions';
import type { ClinicConfigurationSnapshot } from '@/modules/config/repository';
import {
  batchRescheduleTimelineBlocksAction,
  bookAppointmentAction,
  fetchAppointmentCaseBriefAction,
  fetchDayBoardAction,
  findAvailabilityAction,
  insertClinicBreakAction,
  transitionAppointmentAction,
} from '@/modules/scheduling/actions';
import type {
  AppointmentCaseBrief,
  AvailabilityResponse,
  BoardAppointment,
  BookAppointmentResult,
  DayBoardSnapshot,
  SerializedOption,
} from '@/modules/scheduling/repository';
import {
  buildPostgresTimelineProjection,
  computeEffectiveFeeEgp,
} from '@/modules/scheduling/timelineAdapter';
import { STATUS_TRANSITIONS } from '@/modules/scheduling/transitions';
import type { AppointmentStatus } from '@/modules/scheduling/types';
import { reportDelayAction, requestCancelDayAction } from '@/modules/automation/actions';
import { createPatientFileAction, fetchFilePromptsAction } from '@/modules/insights/actions';
import type { CompletedContactPrompt } from '@/modules/insights/service';
import {
  adjustBlockStartWithMagneticBorrow,
  borrowMinutesFromPreviousHour,
  buildVerticalDayGrid,
  moveBlock2DWithMagneticRipple,
  resizeBlockWithAutoRipple,
} from '@/modules/registration/scheduleEngine';
import type { ClinicDayBlock } from '@/modules/registration/types';
import { addDaysToDateKey, formatCairoTime, getCairoDateKey } from '@/lib/timezone';
import { getDictionary, type Locale } from '@/i18n';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  FolderPlus,
  MoreHorizontal,
  Play,
  Plus,
  Radio,
  Stethoscope,
  Users,
  Zap,
} from 'lucide-react';

export interface ScheduleWorkspaceProps {
  locale: Locale;
  canAccessClinical?: boolean;
  onMutated?: () => void;
}

const POLL_MS = 20000;

function cairoIsoForHourMin(dateKey: string, absMin: number): string {
  const safeAbs = Math.max(0, absMin);
  const dayOffset = Math.floor(safeAbs / 1440);
  const dayMin = safeAbs % 1440;
  const targetDateKey = dayOffset > 0 ? addDaysToDateKey(dateKey, dayOffset) : dateKey;
  const h = Math.floor(dayMin / 60);
  const m = dayMin % 60;
  return `${targetDateKey}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+02:00`;
}

export function ScheduleWorkspace({
  locale,
  canAccessClinical = true,
  onMutated,
}: ScheduleWorkspaceProps) {
  const dict = getDictionary(locale);
  const t = dict.board;
  const reg = dict.registration;
  const isAr = locale === 'ar';

  const [config, setConfig] = useState<ClinicConfigurationSnapshot | null>(null);
  const [branchId, setBranchId] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [dateKey, setDateKey] = useState(() => getCairoDateKey());
  const [board, setBoard] = useState<DayBoardSnapshot | null>(null);
  const [filePrompts, setFilePrompts] = useState<CompletedContactPrompt[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedApptId, setSelectedApptId] = useState<string | null>(null);
  const [isShiftMenuOpen, setIsShiftMenuOpen] = useState(false);
  const [optimisticBlocks, setOptimisticBlocks] = useState<ClinicDayBlock[] | null>(null);

  // Follow-up Case Brief for In-Room or Selected Appointment
  const [activeBrief, setActiveBrief] = useState<AppointmentCaseBrief | null>(null);

  // New Booking Drawer State
  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [bookingForm, setBookingForm] = useState({
    providerId: '',
    visitTypeId: '',
    contactName: '',
    contactPhone: '',
    dependentName: '',
    chiefComplaint: '',
    isUrgent: false,
  });
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null);
  const [bookingResult, setBookingResult] = useState<BookAppointmentResult | null>(null);
  const [lastAttempt, setLastAttempt] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchClinicConfigAction()
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) {
          const data = res.data;
          setConfig(data);
          setBranchId((prev) =>
            data.branches.some((b) => b.id === prev) ? prev : data.branches[0]?.id || ''
          );
          setBookingForm((prev) => ({
            ...prev,
            providerId: data.providers.some((p) => p.id === prev.providerId)
              ? prev.providerId
              : data.providers[0]?.id || '',
          }));
        } else if (res.error) {
          setError(res.error);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeOrgId = config?.organization.id || '';

  const refreshBoard = useCallback(async () => {
    if (!activeOrgId || !branchId || !dateKey) return;
    const [boardRes, promptsRes] = await Promise.all([
      fetchDayBoardAction({
        orgId: activeOrgId,
        branchId,
        dateKey,
        providerId: providerFilter || null,
      }),
      fetchFilePromptsAction(activeOrgId),
    ]);
    if (boardRes.success && boardRes.data) {
      setBoard(boardRes.data);
      setError(null);
    } else if (boardRes.error) {
      setError(boardRes.error);
    }
    if (promptsRes.success && promptsRes.data) {
      setFilePrompts(promptsRes.data);
    }
  }, [activeOrgId, branchId, dateKey, providerFilter]);

  useEffect(() => {
    const initialTimer = setTimeout(() => {
      void refreshBoard();
    }, 0);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refreshBoard();
    }, POLL_MS);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(timer);
    };
  }, [refreshBoard]);

  const projection = useMemo(() => {
    if (!config || !board || !branchId) return null;
    return buildPostgresTimelineProjection({
      orgId: activeOrgId,
      branchId,
      providerId: providerFilter || null,
      board,
      workingHours: config.workingHours,
      visitTypes: config.visitTypes,
      automation: config.automationSettings,
    });
  }, [config, board, branchId, activeOrgId, providerFilter]);

  const activeBlocks = useMemo(
    () => optimisticBlocks ?? projection?.blocks ?? [],
    [optimisticBlocks, projection]
  );

  const activeRows = useMemo(() => {
    if (!projection) return [];
    return optimisticBlocks
      ? buildVerticalDayGrid(optimisticBlocks, projection.startHour, projection.endHour)
      : projection.rows;
  }, [projection, optimisticBlocks]);

  const inRoomAppointment = useMemo(
    () => board?.appointments.find((a) => a.status === 'in_visit') || null,
    [board]
  );

  const selectedAppointment: BoardAppointment | null = useMemo(
    () => (selectedApptId && projection ? projection.appointmentById.get(selectedApptId) || null : null),
    [selectedApptId, projection]
  );

  // Automatically load clinical Case Brief when an appointment with a patientId is in room
  useEffect(() => {
    const target = selectedAppointment || inRoomAppointment;
    if (!canAccessClinical || !activeOrgId || !target?.patientId) {
      return;
    }
    let cancelled = false;
    fetchAppointmentCaseBriefAction({ orgId: activeOrgId, appointmentId: target.id }).then((res) => {
      if (!cancelled && res.success) {
        setActiveBrief(res.data ?? null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [canAccessClinical, activeOrgId, selectedAppointment, inRoomAppointment]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const handleTransition = async (apptId: string, to: AppointmentStatus) => {
    if (!activeOrgId) return;
    setIsBusy(true);
    const res = await transitionAppointmentAction({ orgId: activeOrgId, appointmentId: apptId, to });
    setIsBusy(false);
    if (!res.success) {
      setError(res.error || t.errGeneric);
    } else {
      await refreshBoard();
      onMutated?.();
    }
  };

  const handleFinishAndNext = async () => {
    if (!inRoomAppointment) return;
    await handleTransition(inRoomAppointment.id, 'completed');
    const nextWaiting = board?.appointments.find(
      (a) => a.id !== inRoomAppointment.id && (a.status === 'waiting' || a.status === 'arrived')
    );
    if (nextWaiting) {
      await handleTransition(nextWaiting.id, 'in_visit');
    }
  };

  const commitTimelineMutation = async (
    transform: (current: ClinicDayBlock[]) => ClinicDayBlock[]
  ) => {
    if (!activeOrgId || !dateKey || !projection) return;
    const current = optimisticBlocks ?? projection.blocks;
    const nextBlocks = transform(current);

    const prevById = new Map(current.map((b) => [b.id, b]));
    const updates: Array<{
      id: string;
      kind: 'appointment' | 'break';
      newStartAt: string;
      newDurationMin: number;
    }> = [];

    for (const nb of nextBlocks) {
      const prev = prevById.get(nb.id);
      if (!prev) continue;
      if (
        prev.hourSlot !== nb.hourSlot ||
        prev.startMin !== nb.startMin ||
        prev.durationMin !== nb.durationMin
      ) {
        updates.push({
          id: nb.id,
          kind: nb.kind === 'break' ? 'break' : 'appointment',
          newStartAt: cairoIsoForHourMin(dateKey, nb.hourSlot * 60 + nb.startMin),
          newDurationMin: nb.durationMin,
        });
      }
    }

    if (updates.length === 0) return;

    setOptimisticBlocks(nextBlocks);
    const res = await batchRescheduleTimelineBlocksAction({
      orgId: activeOrgId,
      updates,
    });

    if (res.success) {
      await refreshBoard();
      setOptimisticBlocks(null);
      onMutated?.();
    } else {
      setOptimisticBlocks(null);
      setError(res.error || t.errGeneric);
    }
  };

  const handleReportDelay = async (delayMin: number) => {
    const pid = providerFilter || config?.providers[0]?.id;
    if (!activeOrgId || !branchId || !pid || !dateKey) return;
    setIsShiftMenuOpen(false);
    setIsBusy(true);
    const res = await reportDelayAction({
      orgId: activeOrgId,
      branchId,
      providerId: pid,
      dateKey,
      delayMin,
    });
    setIsBusy(false);
    if (res.success && res.data) {
      showNotice(
        isAr
          ? `تم تسجيل تأخير ${res.data.delayMin} دقيقة وإشعار ${res.data.notifiedCount} مريض.`
          : `Reported ${res.data.delayMin}m delay and notified ${res.data.notifiedCount} patients.`
      );
      refreshBoard();
    }
  };

  const handleInsertBreak = async () => {
    const pid = providerFilter || config?.providers[0]?.id;
    if (!activeOrgId || !branchId || !pid || !dateKey) return;
    setIsShiftMenuOpen(false);
    setIsBusy(true);
    const curHour = projection?.currentHour ?? 18;
    const res = await insertClinicBreakAction({
      orgId: activeOrgId,
      branchId,
      providerId: pid,
      dateKey,
      fromIso: cairoIsoForHourMin(dateKey, curHour * 60),
      durationMin: 15,
      label: isAr ? 'استراحة (15 د)' : 'Break (15m)',
    });
    setIsBusy(false);
    if (res.success && res.data) {
      showNotice(
        isAr
          ? `تمت إضافة استراحة 15 دقيقة وترحيل ${res.data.shiftedCount} مواعيد.`
          : `Added 15m break and shifted ${res.data.shiftedCount} appointments.`
      );
      refreshBoard();
    }
  };

  const handleCancelDay = async () => {
    const pid = providerFilter || config?.providers[0]?.id;
    if (!activeOrgId || !branchId || !pid || !dateKey) return;
    setIsShiftMenuOpen(false);
    setIsBusy(true);
    const res = await requestCancelDayAction({ orgId: activeOrgId, branchId, providerId: pid, dateKey });
    setIsBusy(false);
    if (res.success) {
      showNotice(
        isAr
          ? 'تم إرسال طلب إلغاء اليوم إلى الاستقبال للموافقة.'
          : 'Day cancellation request sent to Reception for approval.'
      );
      onMutated?.();
    }
  };

  const handleCreateFile = async (prompt: CompletedContactPrompt) => {
    if (!activeOrgId) return;
    setIsBusy(true);
    const res = await createPatientFileAction({
      orgId: activeOrgId,
      contactId: prompt.contactId,
      appointmentId: prompt.appointmentId,
    });
    setIsBusy(false);
    if (res.success) {
      showNotice(isAr ? `تم فتح ملف لـ ${prompt.contactName}` : `Created folder for ${prompt.contactName}`);
      refreshBoard();
    }
  };

  const loadAvailability = async () => {
    if (!activeOrgId || !branchId || !bookingForm.providerId || !dateKey) return;
    setIsBusy(true);
    setBookingResult(null);
    const res = await findAvailabilityAction({
      orgId: activeOrgId,
      providerId: bookingForm.providerId,
      branchId,
      dateKey,
      visitTypeId: bookingForm.visitTypeId || null,
      isUrgent: bookingForm.isUrgent,
    });
    setIsBusy(false);
    if (res.success && res.data) {
      setAvailability(res.data);
    } else if (res.error) {
      setError(res.error);
    }
  };

  const submitBooking = async (startAt: string, override = false) => {
    if (!activeOrgId || !branchId) return;
    setIsBusy(true);
    setLastAttempt(startAt);
    const res = await bookAppointmentAction({
      orgId: activeOrgId,
      providerId: bookingForm.providerId,
      branchId,
      visitTypeId: bookingForm.visitTypeId || null,
      startAt,
      contactName: bookingForm.contactName,
      contactPhone: bookingForm.contactPhone,
      dependentName: bookingForm.dependentName.trim() || null,
      chiefComplaint: bookingForm.chiefComplaint.trim() || null,
      isUrgent: bookingForm.isUrgent,
      override,
    });
    setIsBusy(false);
    if (res.success && res.data) {
      setBookingResult(res.data);
      if (res.data.created) {
        setAvailability(null);
        setBookingForm((prev) => ({
          ...prev,
          contactName: '',
          contactPhone: '',
          dependentName: '',
          chiefComplaint: '',
        }));
        refreshBoard();
        onMutated?.();
      }
    } else if (res.error) {
      setError(res.error);
    }
  };

  const stats = useMemo(() => {
    const list = board?.appointments ?? [];
    return {
      total: list.filter((a) => a.status !== 'cancelled').length,
      waiting: list.filter((a) => a.status === 'waiting' || a.status === 'arrived').length,
      inVisit: list.filter((a) => a.status === 'in_visit').length,
      completed: list.filter((a) => a.status === 'completed').length,
    };
  }, [board]);

  const branchProviders = config?.providers.filter((p) => p.branchIds.includes(branchId)) ?? [];
  const formProviders = branchProviders.length > 0 ? branchProviders : config?.providers ?? [];

  const statusLabels: Record<AppointmentStatus, string> = {
    booked: t.statusBooked,
    arrived: t.statusArrived,
    waiting: t.statusWaiting,
    in_visit: t.statusInVisit,
    completed: t.statusCompleted,
    no_show: t.statusNoShow,
    cancelled: t.statusCancelled,
  };

  const actionLabels: Partial<Record<AppointmentStatus, string>> = {
    arrived: t.actArrive,
    waiting: t.actWaiting,
    in_visit: t.actStart,
    completed: t.actComplete,
    no_show: t.actNoShow,
    cancelled: t.actCancel,
    booked: t.actUndo,
  };

  if (isLoading || !config) {
    return <LoadingSkeleton />;
  }

  const branchOptions = config.branches.map((b) => ({
    value: b.id,
    label: isAr ? b.nameAr : b.nameEn,
    sublabel: b.area || undefined,
  }));

  const providerOptions = [
    { value: '', label: t.allProviders },
    ...formProviders.map((p) => ({
      value: p.id,
      label: isAr ? p.displayNameAr : p.displayNameEn,
    })),
  ];

  const openNewBookingModal = () => {
    setBookingResult(null);
    setAvailability(null);
    setIsBookingOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar: Branch / Doctor / Date / KPIs / Shift Actions / + New Booking */}
      <div className="rounded-[20px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-3.5 sm:p-4 shadow-2xs flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {config.branches.length > 1 && (
            <div className="w-44">
              <CustomSelect
                ariaLabel={t.branch}
                value={branchId}
                options={branchOptions}
                onChange={(val) => {
                  setOptimisticBlocks(null);
                  setBranchId(val);
                }}
              />
            </div>
          )}

          {formProviders.length > 1 && (
            <div className="w-44">
              <CustomSelect
                ariaLabel={t.provider}
                value={providerFilter}
                options={providerOptions}
                onChange={(val) => {
                  setOptimisticBlocks(null);
                  setProviderFilter(val);
                }}
              />
            </div>
          )}

          <input
            type="date"
            aria-label={t.date}
            value={dateKey}
            onChange={(e) => {
              setOptimisticBlocks(null);
              setDateKey(e.target.value);
              setAvailability(null);
            }}
            className="h-10 px-3.5 rounded-[12px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)] outline-none"
          />

          <div className="flex items-center gap-1.5 text-[11px] font-bold">
            <span className="px-2.5 py-1.5 rounded-[10px] bg-[var(--color-brand-teal-soft)] text-[var(--color-primary-ink)] tabular-nums">
              {stats.total} {isAr ? 'موعد' : 'Booked'}
            </span>
            <span className="px-2.5 py-1.5 rounded-[10px] bg-[var(--color-brand-yellow-soft)] text-[var(--color-status-warning-ink)] tabular-nums">
              {stats.waiting} {isAr ? 'انتظار' : 'Waiting'}
            </span>
            <span className="px-2.5 py-1.5 rounded-[10px] bg-[var(--color-brand-sage-soft)] text-[var(--color-status-success-ink)] tabular-nums">
              {stats.completed} {isAr ? 'منتهي' : 'Done'}
            </span>
            {board && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] bg-[var(--color-surface)] text-[var(--color-ink-muted)]">
                <Radio className="w-3 h-3 text-[var(--color-status-success-ink)]" />
                {formatCairoTime(board.generatedAt, locale)}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 relative">
          {/* Compact Shift Actions Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsShiftMenuOpen((prev) => !prev)}
              className="h-10 px-3.5 rounded-[12px] bg-[var(--color-surface)] hover:bg-[var(--color-surface-raised)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4" />
              <span>{isAr ? 'إجراءات اليوم' : 'Shift Actions'}</span>
            </button>
            {isShiftMenuOpen && (
              <div className="absolute end-0 mt-1.5 w-52 rounded-[14px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] shadow-[var(--shadow-overlay)] py-1.5 z-30 text-xs">
                {[15, 30, 45].map((min) => (
                  <button
                    key={min}
                    type="button"
                    onClick={() => handleReportDelay(min)}
                    className="w-full px-3.5 py-2 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5 text-[var(--color-status-warning-ink)]" />
                    <span>{isAr ? `تأخير ${min} دقيقة` : `Running ${min}m Late`}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleInsertBreak}
                  className="w-full px-3.5 py-2 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                >
                  <Coffee className="w-3.5 h-3.5 text-[var(--color-primary-ink)]" />
                  <span>{isAr ? 'إضافة استراحة 15 دقيقة' : 'Add 15m Break'}</span>
                </button>
                <div className="my-1 border-t border-[var(--color-border-grid)]" />
                <button
                  type="button"
                  onClick={handleCancelDay}
                  className="w-full px-3.5 py-2 text-start font-medium text-[var(--color-status-critical-ink)] hover:bg-[var(--color-status-critical-soft)] flex items-center gap-2 cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إلغاء جدول اليوم' : 'Cancel Day Schedule'}</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => openNewBookingModal()}
            data-testid="new-booking-btn"
            className="h-10 px-4 rounded-[12px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[var(--color-primary-hover)] cursor-pointer shadow-2xs"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>{reg.newBooking}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-[14px] bg-[var(--color-brand-sage-soft)] border border-[var(--color-status-success-border)] text-[var(--color-status-success-ink)] text-xs font-bold">
          {notice}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-[14px] bg-[var(--color-status-critical-soft)] border border-[var(--color-status-critical-border)] text-[var(--color-status-critical-ink)] text-xs font-semibold">
          {error}
        </div>
      )}

      {/* Quiet Inline Prompt for Completed Visits Needing a Patient Folder */}
      {filePrompts.length > 0 && (
        <div className="rounded-[16px] bg-[var(--color-primary-soft)] border border-[var(--color-primary-border)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-bold text-[var(--color-primary-ink)]">
            <FolderPlus className="w-4 h-4 shrink-0" />
            <span>
              {isAr
                ? `${filePrompts[0].contactName} أتمّ الكشف — هل نفتح له ملف مريض إلكتروني؟`
                : `${filePrompts[0].contactName} completed their visit — open a digital patient folder?`}
            </span>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleCreateFile(filePrompts[0])}
            className="px-3.5 py-1.5 rounded-[10px] bg-[var(--color-primary)] text-[var(--color-on-primary)] font-bold cursor-pointer"
          >
            {isAr ? 'فتح ملف الآن' : 'Create Patient File'}
          </button>
        </div>
      )}

      {/* Main Split: 8-Col 2D Vertical Timeline + 4-Col Room & Door Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 rounded-[22px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-4 shadow-2xs">
          {!projection ? (
            <LoadingSkeleton />
          ) : config.branches.length === 0 ? (
            <div className="py-10 text-center space-y-3 text-xs text-[var(--color-ink-muted)]">
              <p>{isAr ? 'لم يتم إعداد فروع للعيادة بعد.' : 'No clinic branches configured yet.'}</p>
              <Link
                href="/onboarding"
                className="inline-flex px-4 py-2 rounded-[12px] bg-[var(--color-primary)] text-[var(--color-on-primary)] font-bold"
              >
                {dict.onboarding.pageTitle}
              </Link>
            </div>
          ) : (
            <VerticalDayTimeline
              allBlocks={activeBlocks}
              rows={activeRows}
              startHour={projection.startHour}
              endHour={projection.endHour}
              currentHour={projection.currentHour}
              selectedBlockId={selectedApptId}
              locale={locale}
              onSelectBlock={(b: ClinicDayBlock) => setSelectedApptId(b.id)}
              onResizeBlock={(blockId, newDur) =>
                commitTimelineMutation((cur) =>
                  resizeBlockWithAutoRipple(
                    cur,
                    blockId,
                    newDur,
                    projection.startHour,
                    projection.endHour
                  )
                )
              }
              onMoveBlock={(blockId, targetHour, targetStartMin) =>
                commitTimelineMutation((cur) =>
                  moveBlock2DWithMagneticRipple(
                    cur,
                    blockId,
                    targetHour * 60 + targetStartMin,
                    projection.startHour,
                    projection.endHour
                  )
                )
              }
              onMoveBlock2D={(blockId, targetAbsStartMin) =>
                commitTimelineMutation((cur) =>
                  moveBlock2DWithMagneticRipple(
                    cur,
                    blockId,
                    targetAbsStartMin,
                    projection.startHour,
                    projection.endHour
                  )
                )
              }
              onAdjustBlockStart={(blockId, newAbsStartMin, mode) =>
                commitTimelineMutation((cur) =>
                  adjustBlockStartWithMagneticBorrow(
                    cur,
                    blockId,
                    newAbsStartMin,
                    mode,
                    projection.startHour,
                    projection.endHour
                  )
                )
              }
              onBorrowFromPrevHour={(targetHour, minutesToBorrow) =>
                commitTimelineMutation((cur) =>
                  borrowMinutesFromPreviousHour(
                    cur,
                    targetHour,
                    minutesToBorrow,
                    projection.startHour,
                    projection.endHour
                  )
                )
              }
              onBookFreeSegment={() => openNewBookingModal()}
            />
          )}
        </div>

        {/* Right Rail: Now in Room + Follow-up Case Brief + Waiting Door Queue */}
        <aside className="lg:col-span-4 space-y-4">
          <section className="rounded-[22px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--color-ink)] flex items-center gap-2">
                <Stethoscope className="w-4 h-4 text-[var(--color-primary-ink)]" />
                <span>{reg.inRoomNow}</span>
              </h2>
              {inRoomAppointment?.queueNumber && (
                <span className="px-2 py-0.5 rounded-full bg-[var(--color-ink)] text-[var(--color-white)] text-[11px] font-mono font-bold">
                  #{inRoomAppointment.queueNumber}
                </span>
              )}
            </div>

            {inRoomAppointment ? (
              <div className="p-3.5 rounded-[16px] bg-[var(--color-brand-teal-soft)]/50 border border-[var(--color-primary-border)] space-y-3">
                <div>
                  <div className="text-sm font-bold text-[var(--color-ink)]">
                    {inRoomAppointment.dependentName
                      ? `${inRoomAppointment.dependentName} (${inRoomAppointment.contactName})`
                      : inRoomAppointment.contactName}
                  </div>
                  <div className="text-[11px] text-[var(--color-ink-muted)] mt-0.5">
                    {(isAr ? inRoomAppointment.visitTypeNameAr : inRoomAppointment.visitTypeNameEn) || '—'} ·{' '}
                    {inRoomAppointment.contactPhone}
                  </div>
                </div>

                {/* Inline Pre-Visit Case Brief for Linked Follow-Ups */}
                {activeBrief && inRoomAppointment.patientId === activeBrief.patientId && (
                  <div className="p-3 rounded-[12px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] space-y-1.5 text-[11px]">
                    <div className="font-bold text-[var(--color-primary-ink)]">
                      {isAr ? 'ملخص سريع للحالة (متابعة)' : 'Follow-Up Case Brief'}
                    </div>
                    <div className="text-[var(--color-ink)]">
                      {activeBrief.primaryConcern || '—'}
                    </div>
                    {activeBrief.allergies.length > 0 && (
                      <div className="text-[var(--color-status-critical-ink)] font-semibold">
                        {isAr ? 'حساسية:' : 'Allergies:'}{' '}
                        {activeBrief.allergies.map((a) => a.substance).join('، ')}
                      </div>
                    )}
                    {activeBrief.activeMedications.length > 0 && (
                      <div className="text-[var(--color-ink-muted)] truncate">
                        {isAr ? 'أدوية حالية:' : 'Active Meds:'}{' '}
                        {activeBrief.activeMedications.map((m) => m.name).join('، ')}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleFinishAndNext}
                    data-testid="finish-call-next-btn"
                    className="px-3.5 py-2 rounded-[10px] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{reg.finishAndCallNext}</span>
                  </button>

                  {inRoomAppointment.patientId && canAccessClinical && (
                    <Link
                      href={`/clinic/patients/${inRoomAppointment.patientId}`}
                      className="px-3.5 py-2 rounded-[10px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)] inline-flex items-center gap-1"
                    >
                      <span>{reg.openClinicalEhr}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-[var(--color-ink-muted)] py-2">
                {isAr ? 'الغرفة جاهزة — اضغط "بدء الكشف" على المريض التالي.' : 'Room ready for next patient.'}
              </p>
            )}
          </section>

          {/* Waiting Queue */}
          <section className="rounded-[22px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--color-ink)] flex items-center gap-2">
                <Users className="w-4 h-4 text-[var(--color-status-warning-ink)]" />
                <span>{reg.doorQueueTitle}</span>
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-[var(--color-surface)] text-[11px] font-mono font-bold text-[var(--color-ink-muted)]">
                {(board?.appointments ?? []).filter((a) => a.status === 'booked' || a.status === 'arrived' || a.status === 'waiting').length}
              </span>
            </div>

            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {(board?.appointments ?? [])
                .filter((a) => a.status === 'booked' || a.status === 'arrived' || a.status === 'waiting')
                .map((a) => (
                  <div
                    key={a.id}
                    className="p-3 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedApptId(a.id)}
                      className="min-w-0 text-start flex-1 cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] font-bold text-[var(--color-primary-ink)]">
                          {a.queueNumber ? `#${a.queueNumber}` : formatCairoTime(a.expectedStartAt, locale)}
                        </span>
                        <span className="text-xs font-bold text-[var(--color-ink)] truncate">
                          {a.dependentName || a.contactName}
                        </span>
                        {a.isUrgent && <Zap className="w-3 h-3 text-[var(--color-status-critical-ink)] shrink-0" />}
                      </div>
                      <div className="text-[11px] text-[var(--color-ink-muted)] truncate">
                        {(isAr ? a.visitTypeNameAr : a.visitTypeNameEn) || '—'} · {statusLabels[a.status]}
                      </div>
                    </button>

                    {a.status === 'booked' ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTransition(a.id, 'arrived')}
                        className="px-2.5 py-1.5 rounded-[10px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-[11px] font-bold text-[var(--color-ink)] shrink-0 cursor-pointer hover:bg-[var(--color-accent)]"
                      >
                        {t.actArrive}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTransition(a.id, 'in_visit')}
                        className="px-2.5 py-1.5 rounded-[10px] bg-[var(--color-ink)] text-[var(--color-white)] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>{t.actStart}</span>
                      </button>
                    )}
                  </div>
                ))}

              {(board?.appointments ?? []).filter(
                (a) => a.status === 'booked' || a.status === 'arrived' || a.status === 'waiting'
              ).length === 0 && (
                <p className="text-xs text-[var(--color-ink-muted)] py-3 text-center">{t.empty}</p>
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Appointment Details Slide-Over Drawer */}
      <SlideOverDrawer
        isOpen={Boolean(selectedAppointment)}
        onClose={() => setSelectedApptId(null)}
        title={
          selectedAppointment
            ? selectedAppointment.dependentName
              ? `${selectedAppointment.dependentName} (${selectedAppointment.contactName})`
              : selectedAppointment.contactName
            : ''
        }
        subtitle={
          selectedAppointment
            ? `${formatCairoTime(selectedAppointment.expectedStartAt, locale)} · ${selectedAppointment.contactPhone}`
            : undefined
        }
      >
        {selectedAppointment && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--color-ink-muted)]">{isAr ? 'الحالة' : 'Status'}</span>
                <span className="font-bold text-[var(--color-ink)]">
                  {statusLabels[selectedAppointment.status]}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--color-ink-muted)]">{isAr ? 'نوع الكشف' : 'Visit Type'}</span>
                <span className="font-bold">
                  {(isAr ? selectedAppointment.visitTypeNameAr : selectedAppointment.visitTypeNameEn) || '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--color-ink-muted)]">{isAr ? 'الرسوم' : 'Fee'}</span>
                <span className="font-mono font-bold">
                  {
                    computeEffectiveFeeEgp(
                      selectedAppointment,
                      config.visitTypes,
                      config.automationSettings
                    ).feeEgp
                  }{' '}
                  EGP
                </span>
              </div>
              {selectedAppointment.chiefComplaint && (
                <div className="pt-1 border-t border-[var(--color-border-grid)]">
                  <span className="text-[var(--color-ink-muted)] block">{isAr ? 'الشكوى' : 'Chief Complaint'}</span>
                  <span className="font-semibold text-[var(--color-ink)]">{selectedAppointment.chiefComplaint}</span>
                </div>
              )}
            </div>

            {/* Dynamic Notification Status Pills */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[var(--color-ink-muted)] flex items-center gap-1">
                <Bell className="w-3.5 h-3.5" />
                <span>{isAr ? 'حالة إشعارات الواتساب' : 'WhatsApp Notification Trail'}</span>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span
                  className={`px-2.5 py-1 rounded-full font-semibold ${
                    selectedAppointment.patientConfirmedAt
                      ? 'bg-[var(--color-brand-sage-soft)] text-[var(--color-status-success-ink)]'
                      : 'bg-[var(--color-surface)] text-[var(--color-ink-muted)]'
                  }`}
                >
                  {selectedAppointment.patientConfirmedAt
                    ? isAr
                      ? '✓ مؤكد من المريض'
                      : '✓ Confirmed by Patient'
                    : isAr
                      ? 'بانتظار تأكيد المريض'
                      : 'Awaiting Confirm'}
                </span>
                {selectedAppointment.reminder2hSentAt && (
                  <span className="px-2.5 py-1 rounded-full bg-[var(--color-primary-soft)] text-[var(--color-primary-ink)] font-semibold">
                    {isAr ? '✓ تذكير قبل ساعتين' : '✓ T-2h Sent'}
                  </span>
                )}
                {selectedAppointment.nextTurnNotifiedAt && (
                  <span className="px-2.5 py-1 rounded-full bg-[var(--color-brand-yellow-soft)] text-[var(--color-status-warning-ink)] font-semibold">
                    {isAr ? '✓ تنبيه الدور التالي' : '✓ Next Turn Sent'}
                  </span>
                )}
              </div>
            </div>

            {/* Status Transitions */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-[var(--color-ink-muted)]">
                {isAr ? 'تحديث الحالة' : 'Update Status'}
              </div>
              <div className="flex flex-wrap gap-2">
                {STATUS_TRANSITIONS[selectedAppointment.status].map((next) => (
                  <button
                    key={next}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleTransition(selectedAppointment.id, next)}
                    className="px-3.5 py-2 rounded-[10px] bg-[var(--color-surface)] hover:bg-[var(--color-accent)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)] cursor-pointer"
                  >
                    {actionLabels[next]}
                  </button>
                ))}
              </div>
            </div>

            {/* Clinical Link */}
            {selectedAppointment.patientId && canAccessClinical && (
              <Link
                href={`/clinic/patients/${selectedAppointment.patientId}`}
                className="w-full py-2.5 px-4 rounded-[12px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <span>{reg.openClinicalEhr}</span>
                <ArrowUpRight className="w-4 h-4" />
              </Link>
            )}
          </div>
        )}
      </SlideOverDrawer>

      {/* New Booking Slide-Over Drawer */}
      <SlideOverDrawer
        isOpen={isBookingOpen}
        onClose={() => setIsBookingOpen(false)}
        title={t.newBooking}
        subtitle={dateKey}
      >
        <div className="space-y-4">
          {formProviders.length > 1 && (
            <FieldGroup label={t.provider}>
              <CustomSelect
                value={bookingForm.providerId}
                options={formProviders.map((p) => ({
                  value: p.id,
                  label: isAr ? p.displayNameAr : p.displayNameEn,
                }))}
                onChange={(val) => {
                  setBookingForm({ ...bookingForm, providerId: val, visitTypeId: '' });
                  setAvailability(null);
                }}
              />
            </FieldGroup>
          )}

          <FieldGroup label={isAr ? 'نوع الزيارة' : 'Visit Type'}>
            <CustomSelect
              value={bookingForm.visitTypeId}
              options={[
                { value: '', label: t.visitTypeAuto },
                ...config.visitTypes.map((v) => ({
                  value: v.id,
                  label: `${isAr ? v.nameAr : v.nameEn} · ${v.durationMin}m · ${v.priceEgp} EGP`,
                })),
              ]}
              onChange={(val) => {
                setBookingForm({ ...bookingForm, visitTypeId: val });
                setAvailability(null);
              }}
            />
          </FieldGroup>

          <FieldGroup label={t.contactName} required>
            <TextInput
              placeholder={isAr ? 'الاسم بالكامل' : 'Full name'}
              value={bookingForm.contactName}
              onChange={(e) => setBookingForm({ ...bookingForm, contactName: e.target.value })}
            />
          </FieldGroup>

          <FieldGroup label={t.contactPhone} required>
            <TextInput
              dir="ltr"
              inputMode="tel"
              placeholder="010XXXXXXXX"
              value={bookingForm.contactPhone}
              onChange={(e) => setBookingForm({ ...bookingForm, contactPhone: e.target.value })}
            />
          </FieldGroup>

          <FieldGroup label={isAr ? 'اسم المريض الفعلي (إن كان الحجز لتابع)' : 'Patient Name (if booking for dependent)'}>
            <TextInput
              placeholder={isAr ? 'اختياري: اسم الطفل أو الوالد/ة' : 'Optional'}
              value={bookingForm.dependentName}
              onChange={(e) => setBookingForm({ ...bookingForm, dependentName: e.target.value })}
            />
          </FieldGroup>

          <FieldGroup label={isAr ? 'سبب الزيارة / الشكوى' : 'Reason / Chief Complaint'}>
            <TextInput
              placeholder={isAr ? 'اختياري' : 'Optional'}
              value={bookingForm.chiefComplaint}
              onChange={(e) => setBookingForm({ ...bookingForm, chiefComplaint: e.target.value })}
            />
          </FieldGroup>

          <label className="flex items-center gap-2 text-xs font-semibold text-[var(--color-ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={bookingForm.isUrgent}
              onChange={(e) => {
                setBookingForm({ ...bookingForm, isUrgent: e.target.checked });
                setAvailability(null);
              }}
            />
            <span>{t.urgent}</span>
          </label>

          <button
            type="button"
            disabled={isBusy || !bookingForm.providerId}
            onClick={loadAvailability}
            className="w-full py-2.5 rounded-[12px] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>{t.findSlots}</span>
          </button>

          {availability && (
            <div className="space-y-2.5 pt-2 border-t border-[var(--color-border-grid)]">
              {availability.options.length === 0 ? (
                <p className="text-xs text-[var(--color-ink-muted)]">{t.noSlots}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {availability.options.map((o: SerializedOption) => (
                    <button
                      key={`${o.blockId}-${o.startAt}`}
                      type="button"
                      disabled={isBusy || !bookingForm.contactName || !bookingForm.contactPhone}
                      onClick={() => submitBooking(o.startAt)}
                      className="px-3.5 py-2 rounded-[10px] bg-[var(--color-surface)] hover:bg-[var(--color-primary-soft)] border border-[var(--color-border-hairline)] text-xs font-bold font-mono text-[var(--color-ink)] cursor-pointer disabled:opacity-40"
                    >
                      {o.mode === 'queue'
                        ? `${t.modeQueue} (${o.remaining})`
                        : formatCairoTime(o.startAt, locale)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {bookingResult?.created && (
            <div className="p-3 rounded-[12px] bg-[var(--color-brand-sage-soft)] text-[var(--color-status-success-ink)] text-xs font-bold flex items-center gap-2">
              <Check className="w-4 h-4" />
              <span>{t.bookedOk}</span>
            </div>
          )}

          {bookingResult && !bookingResult.created && bookingResult.needsOverride && lastAttempt && (
            <div className="p-3 rounded-[12px] bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning-ink)] text-xs space-y-2">
              <div className="font-bold">{t.pendingTitle}</div>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => submitBooking(lastAttempt, true)}
                className="px-3.5 py-1.5 rounded-[10px] bg-[var(--color-ink)] text-[var(--color-white)] font-bold cursor-pointer"
              >
                {t.bookAnyway}
              </button>
            </div>
          )}
        </div>
      </SlideOverDrawer>
    </div>
  );
}

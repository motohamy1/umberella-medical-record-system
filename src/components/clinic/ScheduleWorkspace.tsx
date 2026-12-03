'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { VerticalDayTimeline } from '@/components/registration/VerticalDayTimeline';
import { ConnectionStatusBanner } from '@/components/clinic/ConnectionStatusBanner';
import {
  applyOutboxToBoard,
  enqueueOutboxItem,
  isNetworkOrUnavailableError,
  listOutboxItems,
  loadLatestConfigSnapshot,
  loadScheduleSnapshot,
  removeOutboxItem,
  saveScheduleSnapshot,
  snapshotKey,
  updateOutboxItem,
  type OfflineOutboxItem,
} from '@/lib/resilience/offlineClinicStore';
import {
  CustomSelect,
  FieldGroup,
  SlideOverDrawer,
  TextInput,
} from '@/components/primitives/FormControls';
import {
  DatePicker,
  TimePicker,
  formatDurationBadge,
  formatTime12h,
} from '@/components/primitives/DateTimePickers';
import { LoadingSkeleton } from '@/components/state/LoadingSkeleton';
import {
  bulkReplaceWorkingHoursAction,
  fetchClinicConfigAction,
} from '@/modules/config/actions';
import type { ClinicConfigurationSnapshot } from '@/modules/config/repository';
import {
  getShiftDurationMinutes,
  isOvernightShift,
  isValidWorkingShift,
  parseTimeToMinutes,
  type BookingMode,
} from '@/modules/config/schemas';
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
import type { ClinicDayBlock, FreeHourSegment } from '@/modules/registration/types';
import { addDaysToDateKey, formatCairoTime, getCairoDateKey, weekdayOfDateKey } from '@/lib/timezone';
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
const DAY_NAMES_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const DAY_NAMES_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const HOURS_PRESETS = [
  { start: '14:00', end: '21:00', ar: '2 م – 9 م', en: '2 PM – 9 PM' },
  { start: '15:00', end: '02:00', ar: '3 م – 2 ص (+1)', en: '3 PM – 2 AM (+1)' },
  { start: '16:00', end: '22:00', ar: '4 م – 10 م', en: '4 PM – 10 PM' },
  { start: '10:00', end: '15:00', ar: '10 ص – 3 م', en: '10 AM – 3 PM' },
];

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
  const [extraEarlyHours, setExtraEarlyHours] = useState(0);
  const [extraLateHours, setExtraLateHours] = useState(0);
  const [isHoursPopoverOpen, setIsHoursPopoverOpen] = useState(false);
  const [hoursError, setHoursError] = useState<string | null>(null);
  const [hoursDraft, setHoursDraft] = useState<{
    startTime: string;
    endTime: string;
    bookingMode: BookingMode;
    scope: 'today' | 'weekday' | 'all_open';
  }>({
    startTime: '14:00',
    endTime: '21:00',
    bookingMode: 'hybrid',
    scope: 'weekday',
  });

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
    customTime: '17:00',
    customNextDay: false,
  });
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null);
  const [bookingResult, setBookingResult] = useState<BookAppointmentResult | null>(null);
  const [lastAttempt, setLastAttempt] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [connectionState, setConnectionState] = useState<'online' | 'reconnecting' | 'offline'>('online');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [outboxItems, setOutboxItems] = useState<OfflineOutboxItem[]>([]);
  const [isSyncingOutbox, setIsSyncingOutbox] = useState(false);
  const syncLockRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetchClinicConfigAction()
      .then(async (res) => {
        if (cancelled) return;
        if (res.success && res.data) {
          const data = res.data;
          setConfig(data);
          setConnectionState('online');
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
          if (isNetworkOrUnavailableError(res.error)) {
            const cachedCfg = await loadLatestConfigSnapshot();
            if (!cancelled && cachedCfg) {
              setConfig(cachedCfg);
              setConnectionState('offline');
              setBranchId((prev) =>
                cachedCfg.branches.some((b) => b.id === prev) ? prev : cachedCfg.branches[0]?.id || ''
              );
              setBookingForm((prev) => ({
                ...prev,
                providerId: cachedCfg.providers.some((p) => p.id === prev.providerId)
                  ? prev.providerId
                  : cachedCfg.providers[0]?.id || '',
              }));
              return;
            }
          }
          setError(res.error);
        }
      })
      .catch(async (err) => {
        if (cancelled) return;
        const cachedCfg = await loadLatestConfigSnapshot();
        if (!cancelled && cachedCfg) {
          setConfig(cachedCfg);
          setConnectionState('offline');
          setBranchId((prev) =>
            cachedCfg.branches.some((b) => b.id === prev) ? prev : cachedCfg.branches[0]?.id || ''
          );
          setBookingForm((prev) => ({
            ...prev,
            providerId: cachedCfg.providers.some((p) => p.id === prev.providerId)
              ? prev.providerId
              : cachedCfg.providers[0]?.id || '',
          }));
        } else if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load clinic config');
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
    try {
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
        const syncedAt = Date.now();
        setBoard(boardRes.data);
        setLastSyncedAt(syncedAt);
        setConnectionState('online');
        setError(null);
        void saveScheduleSnapshot({
          key: snapshotKey(activeOrgId, branchId, dateKey),
          orgId: activeOrgId,
          branchId,
          dateKey,
          savedAt: syncedAt,
          board: boardRes.data,
          config: config ?? undefined,
        });
      } else if (boardRes.error) {
        if (isNetworkOrUnavailableError(boardRes.error)) {
          const cached = await loadScheduleSnapshot(activeOrgId, branchId, dateKey);
          if (cached) {
            setBoard(cached.board);
            setLastSyncedAt(cached.savedAt);
          }
          setConnectionState('offline');
        } else {
          setError(boardRes.error);
        }
      }
      if (promptsRes.success && promptsRes.data) {
        setFilePrompts(promptsRes.data);
      }
    } catch (err) {
      if (isNetworkOrUnavailableError(err)) {
        const cached = await loadScheduleSnapshot(activeOrgId, branchId, dateKey);
        if (cached) {
          setBoard(cached.board);
          setLastSyncedAt(cached.savedAt);
        }
        setConnectionState('offline');
      } else {
        setError(err instanceof Error ? err.message : t.errGeneric);
      }
    }
  }, [activeOrgId, branchId, dateKey, providerFilter, config, t.errGeneric]);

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

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  }, []);

  const reloadOutbox = useCallback(async () => {
    if (!activeOrgId) return [] as OfflineOutboxItem[];
    const items = await listOutboxItems(activeOrgId);
    setOutboxItems(items);
    return items;
  }, [activeOrgId]);

  const flushOutbox = useCallback(async () => {
    if (!activeOrgId || syncLockRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    syncLockRef.current = true;
    setIsSyncingOutbox(true);
    try {
      const items = await listOutboxItems(activeOrgId);
      const pending = items.filter((i) => i.status === 'pending' || i.status === 'failed');
      if (pending.length === 0) {
        setOutboxItems(items);
        return;
      }

      let syncedCount = 0;
      for (const item of pending) {
        if (item.type === 'transition') {
          try {
            const res = await transitionAppointmentAction({
              orgId: item.orgId,
              appointmentId: item.payload.appointmentId,
              to: item.payload.to,
            });
            if (res.success) {
              await removeOutboxItem(item.id);
              syncedCount++;
            } else if (
              res.error === 'INVALID_TRANSITION' ||
              res.error === 'NOT_FOUND'
            ) {
              await updateOutboxItem(item.id, {
                status: 'conflict',
                attempts: item.attempts + 1,
                lastError:
                  res.error === 'NOT_FOUND'
                    ? isAr
                      ? 'الموعد لم يعد موجوداً'
                      : 'Appointment no longer exists'
                    : isAr
                      ? 'تغيرت حالة الموعد على جهاز آخر'
                      : 'Appointment status changed on another device',
              });
            } else if (isNetworkOrUnavailableError(res.error)) {
              setConnectionState('offline');
              break;
            } else {
              await updateOutboxItem(item.id, {
                status: 'failed',
                attempts: item.attempts + 1,
                lastError: res.error || (isAr ? 'تعذرت المزامنة' : 'Sync failed'),
              });
            }
          } catch (err) {
            if (isNetworkOrUnavailableError(err)) {
              setConnectionState('offline');
              break;
            }
            await updateOutboxItem(item.id, {
              status: 'failed',
              attempts: item.attempts + 1,
              lastError: err instanceof Error ? err.message : 'Sync failed',
            });
          }
          continue;
        }

        try {
          const res = await bookAppointmentAction({
            orgId: item.orgId,
            providerId: item.payload.providerId,
            branchId: item.branchId,
            visitTypeId: item.payload.visitTypeId,
            startAt: item.payload.startAt,
            sessionDateKey: item.payload.sessionDateKey,
            contactName: item.payload.contactName,
            contactPhone: item.payload.contactPhone,
            dependentName: item.payload.dependentName,
            chiefComplaint: item.payload.chiefComplaint,
            isUrgent: item.payload.isUrgent,
            override: item.payload.override,
            clientRequestId: item.id,
          });
          if (res.success && res.data?.created) {
            await removeOutboxItem(item.id);
            syncedCount++;
          } else if (res.success && res.data && !res.data.created) {
            await updateOutboxItem(item.id, {
              status: 'conflict',
              attempts: item.attempts + 1,
              lastError: isAr
                ? `تعارض في الموعد (${res.data.reasons.join(', ')})`
                : `Booking conflict (${res.data.reasons.join(', ')})`,
            });
          } else if (isNetworkOrUnavailableError(res.error)) {
            setConnectionState('offline');
            break;
          } else {
            await updateOutboxItem(item.id, {
              status: 'conflict',
              attempts: item.attempts + 1,
              lastError: res.error || (isAr ? 'تعذر تأكيد الحجز' : 'Booking rejected'),
            });
          }
        } catch (err) {
          if (isNetworkOrUnavailableError(err)) {
            setConnectionState('offline');
            break;
          }
          await updateOutboxItem(item.id, {
            status: 'failed',
            attempts: item.attempts + 1,
            lastError: err instanceof Error ? err.message : 'Sync failed',
          });
        }
      }

      const remaining = await listOutboxItems(activeOrgId);
      setOutboxItems(remaining);
      if (syncedCount > 0) {
        setConnectionState('online');
        await refreshBoard();
        onMutated?.();
        showNotice(
          isAr
            ? `تمت مزامنة ${syncedCount} إجراء مع قاعدة البيانات.`
            : `Synced ${syncedCount} offline reception action(s).`
        );
      }
    } finally {
      syncLockRef.current = false;
      setIsSyncingOutbox(false);
    }
  }, [activeOrgId, isAr, refreshBoard, onMutated, showNotice]);

  useEffect(() => {
    if (!activeOrgId) return;
    let cancelled = false;
    listOutboxItems(activeOrgId).then((items) => {
      if (!cancelled) setOutboxItems(items);
    });

    const handleOffline = () => setConnectionState('offline');
    const handleOnline = async () => {
      setConnectionState('reconnecting');
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (!cancelled && res.ok) {
          setConnectionState('online');
          void flushOutbox();
        } else if (!cancelled) {
          setConnectionState('offline');
        }
      } catch {
        if (!cancelled) setConnectionState('offline');
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      cancelled = true;
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [activeOrgId, flushOutbox]);

  useEffect(() => {
    if (!activeOrgId) return;
    const hasPending = outboxItems.some((i) => i.status === 'pending' || i.status === 'failed');
    if (connectionState === 'online' && !hasPending) return;

    const timer = setInterval(async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (res.ok) {
          setConnectionState('online');
          await flushOutbox();
        } else {
          setConnectionState('offline');
        }
      } catch {
        setConnectionState('offline');
      }
    }, 15000);

    return () => clearInterval(timer);
  }, [activeOrgId, connectionState, outboxItems, flushOutbox]);

  const outboxProjection = useMemo(
    () => (board ? applyOutboxToBoard(board, outboxItems, branchId, dateKey) : null),
    [board, outboxItems, branchId, dateKey]
  );
  const effectiveBoard = outboxProjection?.board ?? board;

  const projection = useMemo(() => {
    if (!config || !effectiveBoard || !branchId) return null;
    return buildPostgresTimelineProjection({
      orgId: activeOrgId,
      branchId,
      providerId: providerFilter || null,
      board: effectiveBoard,
      workingHours: config.workingHours,
      visitTypes: config.visitTypes,
      automation: config.automationSettings,
      extraEarlyHours,
      extraLateHours,
    });
  }, [config, effectiveBoard, branchId, activeOrgId, providerFilter, extraEarlyHours, extraLateHours]);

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
    () => effectiveBoard?.appointments.find((a) => a.status === 'in_visit') || null,
    [effectiveBoard]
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

  const handleTransition = async (apptId: string, to: AppointmentStatus) => {
    if (!activeOrgId) return;
    if (apptId.startsWith('offline-')) {
      showNotice(
        isAr
          ? 'بانتظار مزامنة الحجز مع قاعدة البيانات أولاً.'
          : 'Waiting for offline booking to sync first.'
      );
      return;
    }

    const targetAppt = effectiveBoard?.appointments.find((a) => a.id === apptId);
    const patientLabel = targetAppt?.contactName || apptId;
    const queueTransition = async () => {
      await enqueueOutboxItem({
        type: 'transition',
        id: `offline-tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        orgId: activeOrgId,
        branchId,
        dateKey,
        createdAt: Date.now(),
        status: 'pending',
        attempts: 0,
        payload: { appointmentId: apptId, to, patientLabel },
      });
      await reloadOutbox();
      showNotice(
        isAr
          ? 'تم حفظ التحديث محلياً — سيتزامن فور عودة الاتصال.'
          : 'Saved offline — will sync automatically when online.'
      );
    };

    if (
      connectionState !== 'online' ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      await queueTransition();
      return;
    }

    setIsBusy(true);
    try {
      const res = await transitionAppointmentAction({ orgId: activeOrgId, appointmentId: apptId, to });
      if (!res.success) {
        if (isNetworkOrUnavailableError(res.error)) {
          setConnectionState('offline');
          await queueTransition();
        } else {
          setError(res.error || t.errGeneric);
        }
      } else {
        await refreshBoard();
        onMutated?.();
      }
    } catch (err) {
      if (isNetworkOrUnavailableError(err)) {
        setConnectionState('offline');
        await queueTransition();
      } else {
        setError(err instanceof Error ? err.message : t.errGeneric);
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleFinishAndNext = async () => {
    if (!inRoomAppointment) return;
    await handleTransition(inRoomAppointment.id, 'completed');
    const nextWaiting = effectiveBoard?.appointments.find(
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
      sessionDateKey: dateKey,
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
    const clientRequestId = `offline-bk-${crypto.randomUUID()}`;
    const selectedVisitType = config?.visitTypes.find((v) => v.id === bookingForm.visitTypeId);
    const queueOfflineBooking = async () => {
      await enqueueOutboxItem({
        type: 'book',
        id: clientRequestId,
        orgId: activeOrgId,
        branchId,
        dateKey,
        createdAt: Date.now(),
        status: 'pending',
        attempts: 0,
        payload: {
          providerId: bookingForm.providerId,
          visitTypeId: bookingForm.visitTypeId || null,
          startAt,
          sessionDateKey: dateKey,
          contactName: bookingForm.contactName,
          contactPhone: bookingForm.contactPhone,
          dependentName: bookingForm.dependentName.trim() || null,
          chiefComplaint: bookingForm.chiefComplaint.trim() || null,
          isUrgent: bookingForm.isUrgent,
          override,
          visitTypeLabel: selectedVisitType
            ? isAr
              ? selectedVisitType.nameAr
              : selectedVisitType.nameEn
            : undefined,
          durationMin: selectedVisitType?.durationMin,
        },
      });
      await reloadOutbox();
      setAvailability(null);
      setIsBookingOpen(false);
      setBookingForm((prev) => ({
        ...prev,
        contactName: '',
        contactPhone: '',
        dependentName: '',
        chiefComplaint: '',
      }));
      showNotice(
        isAr
          ? 'تم حفظ الحجز محلياً وسيتم تأكيده تلقائياً عند عودة الاتصال.'
          : 'Booking saved offline and will sync automatically on reconnect.'
      );
    };

    if (
      connectionState !== 'online' ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      await queueOfflineBooking();
      return;
    }

    setIsBusy(true);
    setLastAttempt(startAt);
    try {
      const res = await bookAppointmentAction({
        orgId: activeOrgId,
        providerId: bookingForm.providerId,
        branchId,
        visitTypeId: bookingForm.visitTypeId || null,
        startAt,
        sessionDateKey: dateKey,
        contactName: bookingForm.contactName,
        contactPhone: bookingForm.contactPhone,
        dependentName: bookingForm.dependentName.trim() || null,
        chiefComplaint: bookingForm.chiefComplaint.trim() || null,
        isUrgent: bookingForm.isUrgent,
        override,
        clientRequestId,
      });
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
        if (isNetworkOrUnavailableError(res.error)) {
          setConnectionState('offline');
          await queueOfflineBooking();
        } else {
          setError(res.error);
        }
      }
    } catch (err) {
      if (isNetworkOrUnavailableError(err)) {
        setConnectionState('offline');
        await queueOfflineBooking();
      } else {
        setError(err instanceof Error ? err.message : t.errGeneric);
      }
    } finally {
      setIsBusy(false);
    }
  };

  const stats = useMemo(() => {
    const list = effectiveBoard?.appointments ?? [];
    return {
      total: list.filter((a) => a.status !== 'cancelled').length,
      waiting: list.filter((a) => a.status === 'waiting' || a.status === 'arrived').length,
      inVisit: list.filter((a) => a.status === 'in_visit').length,
      completed: list.filter((a) => a.status === 'completed').length,
    };
  }, [effectiveBoard]);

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

  const activeWeekday = dateKey ? weekdayOfDateKey(dateKey) : 6;
  const activeDayShift = useMemo(() => {
    if (!config || !branchId) return null;
    return (
      config.workingHours.find(
        (w) =>
          w.weekday === activeWeekday &&
          w.branchId === branchId &&
          (!providerFilter || w.providerId === providerFilter)
      ) || null
    );
  }, [config, branchId, activeWeekday, providerFilter]);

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

  const openNewBookingModal = (seg?: FreeHourSegment) => {
    setBookingResult(null);
    setAvailability(null);
    setBookingForm((prev) => {
      const nextTime = seg
        ? `${String(seg.hourSlot % 24).padStart(2, '0')}:${String(seg.startMin).padStart(2, '0')}`
        : prev.customTime || '17:00';
      return {
        ...prev,
        providerId: prev.providerId || providerFilter || formProviders[0]?.id || '',
        customTime: nextTime,
        customNextDay: seg ? seg.hourSlot >= 24 : false,
      };
    });
    setIsBookingOpen(true);
  };

  const openHoursPopover = () => {
    const fallbackStart = projection ? `${String(projection.startHour).padStart(2, '0')}:00` : '14:00';
    const fallbackEnd = projection
      ? `${String(Math.min(23, projection.endHour + 1)).padStart(2, '0')}:00`
      : '21:00';
    setHoursDraft({
      startTime: activeDayShift?.startTime || fallbackStart,
      endTime: activeDayShift?.endTime || fallbackEnd,
      bookingMode: activeDayShift?.bookingMode || 'hybrid',
      scope: 'weekday',
    });
    setHoursError(null);
    setIsHoursPopoverOpen((prev) => !prev);
  };

  const handleSaveClinicHours = async () => {
    if (!isValidWorkingShift(hoursDraft.startTime, hoursDraft.endTime)) {
      setHoursError(
        isAr
          ? 'وقت الإغلاق يجب أن يكون بعد وقت الفتح (أو حتى 6:00 ص لليوم التالي للشيفت الليلي).'
          : 'Closing time must be after opening time (or up to 6:00 AM next day for overnight shifts).'
      );
      return;
    }

    if (hoursDraft.scope === 'today') {
      const wantStartH = Math.floor(parseTimeToMinutes(hoursDraft.startTime) / 60);
      const wantEndMin =
        parseTimeToMinutes(hoursDraft.endTime) +
        (isOvernightShift(hoursDraft.startTime, hoursDraft.endTime) ? 1440 : 0);
      const wantEndH = Math.min(29, Math.max(wantStartH, Math.floor((wantEndMin - 1) / 60)));
      if (projection) {
        if (wantStartH < projection.startHour) {
          setExtraEarlyHours((prev) => prev + (projection.startHour - wantStartH));
        }
        if (wantEndH > projection.endHour) {
          setExtraLateHours((prev) => prev + (wantEndH - projection.endHour));
        }
      }
      setIsHoursPopoverOpen(false);
      const nextDayMark = isOvernightShift(hoursDraft.startTime, hoursDraft.endTime) ? ' (+1)' : '';
      showNotice(
        isAr
          ? `تم ضبط نافذة اليوم مؤقتاً (${formatTime12h(hoursDraft.startTime, locale)} – ${formatTime12h(hoursDraft.endTime, locale)}${nextDayMark})`
          : `Today's flexible view set (${formatTime12h(hoursDraft.startTime, locale)} – ${formatTime12h(hoursDraft.endTime, locale)}${nextDayMark})`
      );
      return;
    }

    const pid = providerFilter || config?.providers[0]?.id;
    if (!activeOrgId || !branchId || !pid) return;

    const openWeekdays = Array.from(
      new Set(
        (config?.workingHours ?? [])
          .filter((w) => w.branchId === branchId && w.providerId === pid)
          .map((w) => w.weekday)
      )
    );
    const targetWeekdays =
      hoursDraft.scope === 'all_open'
        ? openWeekdays.length > 0
          ? openWeekdays
          : [6, 0, 1, 2, 3, 4]
        : [activeWeekday];

    setIsBusy(true);
    const res = await bulkReplaceWorkingHoursAction(activeOrgId, {
      providerId: pid,
      branchId,
      weekdays: targetWeekdays,
      startTime: hoursDraft.startTime,
      endTime: hoursDraft.endTime,
      bookingMode: hoursDraft.bookingMode,
      capacity: activeDayShift?.capacity ?? 24,
    });
    setIsBusy(false);

    if (!res.success || !res.data) {
      setHoursError(res.error || t.errGeneric);
      return;
    }

    setConfig(res.data);
    setExtraEarlyHours(0);
    setExtraLateHours(0);
    setIsHoursPopoverOpen(false);
    showNotice(
      isAr
        ? `تم تحديث مواعيد العمل (${formatTime12h(hoursDraft.startTime, locale)} – ${formatTime12h(hoursDraft.endTime, locale)})`
        : `Clinic hours saved (${formatTime12h(hoursDraft.startTime, locale)} – ${formatTime12h(hoursDraft.endTime, locale)})`
    );
    await refreshBoard();
    onMutated?.();
  };

  return (
    <div className="space-y-4">
      <ConnectionStatusBanner
        locale={locale}
        connectionState={connectionState}
        lastSyncedAt={lastSyncedAt}
        outboxItems={outboxItems}
        isSyncingOutbox={isSyncingOutbox}
        onSyncNow={() => {
          void flushOutbox();
        }}
        onDiscardItem={(id) => {
          void removeOutboxItem(id).then(() => reloadOutbox());
        }}
      />

      {/* Top Toolbar: Branch / Doctor / Date / KPIs / Shift Actions / + New Booking */}
      <div className="rounded-[var(--radius-card)] glass-card p-3.5 sm:p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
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

          <DatePicker
            ariaLabel={t.date}
            value={dateKey}
            locale={locale}
            showStepButtons
            onChange={(dk) => {
              setOptimisticBlocks(null);
              setExtraEarlyHours(0);
              setExtraLateHours(0);
              setDateKey(dk);
              setAvailability(null);
            }}
          />

          {/* Direct Clinic Hours Pill & Quick Adjust Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={openHoursPopover}
              className="h-10 px-3.5 rounded-[var(--radius-pill)] pill-bevel text-xs font-bold text-[var(--color-ink)] inline-flex items-center gap-1.5 cursor-pointer hover:shadow-[var(--shadow-border-hover)] active:scale-[0.96] transition-[transform,box-shadow] duration-150 ease-out"
              title={isAr ? 'تعديل ساعات عمل العيادة' : 'Adjust clinic hours'}
            >
              <Clock className="w-3.5 h-3.5 text-[var(--color-primary-ink)] shrink-0" />
              <span className="whitespace-nowrap">
                {activeDayShift
                  ? `${formatTime12h(activeDayShift.startTime, locale)} – ${formatTime12h(activeDayShift.endTime, locale)}${isOvernightShift(activeDayShift.startTime, activeDayShift.endTime) ? ' (+1)' : ''}`
                  : isAr
                    ? 'ضبط ساعات اليوم'
                    : 'Clinic Hours'}
              </span>
            </button>

            {isHoursPopoverOpen && (
              <div className="absolute top-full start-0 mt-2 z-50 w-[330px] sm:w-[360px] rounded-[20px] glass-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[var(--color-ink)]">
                    {isAr
                      ? `مواعيد العيادة (${DAY_NAMES_AR[activeWeekday]})`
                      : `Clinic Hours (${DAY_NAMES_EN[activeWeekday]})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsHoursPopoverOpen(false)}
                    className="text-xs text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <FieldGroup label={isAr ? 'فتح العيادة' : 'Opens'}>
                    <TimePicker
                      value={hoursDraft.startTime}
                      locale={locale}
                      onChange={(val) => {
                        setHoursError(null);
                        setHoursDraft((d) => ({ ...d, startTime: val }));
                      }}
                    />
                  </FieldGroup>
                  <FieldGroup label={isAr ? 'إغلاق العيادة' : 'Closes'}>
                    <TimePicker
                      value={hoursDraft.endTime}
                      locale={locale}
                      onChange={(val) => {
                        setHoursError(null);
                        setHoursDraft((d) => ({ ...d, endTime: val }));
                      }}
                    />
                  </FieldGroup>
                </div>

                {isOvernightShift(hoursDraft.startTime, hoursDraft.endTime) &&
                  isValidWorkingShift(hoursDraft.startTime, hoursDraft.endTime) && (
                    <div className="px-3 py-1.5 rounded-[10px] bg-[var(--color-brand-teal-soft)] text-[var(--color-primary-ink)] text-[11px] font-bold">
                      {isAr
                        ? `يمتد لبعد منتصف الليل (اليوم التالي) · ${formatDurationBadge(getShiftDurationMinutes(hoursDraft.startTime, hoursDraft.endTime), 'ar')}`
                        : `Extends past midnight (next day) · ${formatDurationBadge(getShiftDurationMinutes(hoursDraft.startTime, hoursDraft.endTime), 'en')}`}
                    </div>
                  )}

                <div className="flex flex-wrap gap-1.5">
                  {HOURS_PRESETS.map((p) => (
                    <button
                      key={`${p.start}-${p.end}`}
                      type="button"
                      onClick={() => {
                        setHoursError(null);
                        setHoursDraft((d) => ({ ...d, startTime: p.start, endTime: p.end }));
                      }}
                      className="px-2.5 py-1 rounded-[9px] bg-[var(--color-surface)] hover:bg-[var(--color-accent)]/40 text-[11px] font-bold text-[var(--color-ink)] cursor-pointer"
                    >
                      {isAr ? p.ar : p.en}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5 pt-1 border-t border-[var(--color-border-grid)]">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-ink-muted)]">
                    {isAr ? 'نطاق التعديل' : 'Apply to'}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'today', ar: 'اليوم فقط (مرن)', en: 'Today only' },
                        { id: 'weekday', ar: `كل ${DAY_NAMES_AR[activeWeekday]}`, en: `Every ${DAY_NAMES_EN[activeWeekday].slice(0, 3)}` },
                        { id: 'all_open', ar: 'كل الأيام', en: 'All open days' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setHoursDraft((d) => ({ ...d, scope: opt.id }))}
                        className={`px-2 py-1.5 rounded-[10px] text-[11px] font-bold cursor-pointer border transition-colors ${
                          hoursDraft.scope === opt.id
                            ? 'bg-[var(--color-ink)] text-[var(--color-white)] border-[var(--color-ink)]'
                            : 'bg-[var(--color-surface)] text-[var(--color-ink-muted)] border-[var(--color-border-hairline)] hover:text-[var(--color-ink)]'
                        }`}
                      >
                        {isAr ? opt.ar : opt.en}
                      </button>
                    ))}
                  </div>
                </div>

                {hoursError && (
                  <div className="p-2.5 rounded-[10px] bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] text-[11px] font-bold">
                    {hoursError}
                  </div>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleSaveClinicHours}
                  className="w-full h-9 rounded-[11px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isAr ? 'حفظ ساعات العمل' : 'Apply Clinic Hours'}
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex items-baseline gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-brand-teal-soft)] border border-[var(--color-status-info-border)]/70">
              <span className="text-base font-light text-[var(--color-ink)] tabular-nums leading-none">
                {stats.total}
              </span>
              <span className="text-[11px] font-bold text-[var(--color-status-info-ink)]">
                {isAr ? 'موعد' : 'Booked'}
              </span>
            </div>
            <div className="inline-flex items-baseline gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-brand-yellow-soft)] border border-[var(--color-status-warning-border)]/70">
              <span className="text-base font-light text-[var(--color-ink)] tabular-nums leading-none">
                {stats.waiting}
              </span>
              <span className="text-[11px] font-bold text-[var(--color-status-warning-ink)]">
                {isAr ? 'انتظار' : 'Waiting'}
              </span>
            </div>
            <div className="inline-flex items-baseline gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-brand-sage-soft)] border border-[var(--color-status-success-border)]/70">
              <span className="text-base font-light text-[var(--color-ink)] tabular-nums leading-none">
                {stats.completed}
              </span>
              <span className="text-[11px] font-bold text-[var(--color-status-success-ink)]">
                {isAr ? 'منتهي' : 'Done'}
              </span>
            </div>
            {board && (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] surface-recessed text-[11px] font-semibold text-[var(--color-ink-muted)] tabular-nums">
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
              className="h-10 px-3.5 rounded-[var(--radius-pill)] pill-bevel text-xs font-bold text-[var(--color-ink)] hover:bg-[var(--color-white)] hover:shadow-[var(--shadow-border-hover)] active:scale-[0.96] transition-[transform,background-color,box-shadow] duration-150 ease-out inline-flex items-center gap-1.5 cursor-pointer"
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
            className="h-10 ps-3.5 pe-4 rounded-[var(--radius-pill)] glass-dark text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-110 active:scale-[0.96] transition-[transform,filter] duration-150 ease-out cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5] text-[var(--color-primary)]" />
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
            className="px-3.5 py-1.5 rounded-[var(--radius-pill)] glass-primary text-[var(--color-on-primary)] font-bold cursor-pointer active:scale-[0.96] transition-[transform,filter] duration-150 ease-out hover:brightness-95"
          >
            {isAr ? 'فتح ملف الآن' : 'Create Patient File'}
          </button>
        </div>
      )}

      {/* Main Split: 8-Col 2D Vertical Timeline + 4-Col Room & Door Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 rounded-[var(--radius-card)] glass-card p-4">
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
            <div className="space-y-2.5">
              {projection.startHour > 6 && (
                <div className="flex items-center justify-between px-1">
                  <button
                    type="button"
                    onClick={() => setExtraEarlyHours((h) => h + 1)}
                    className="px-3 py-1 rounded-full bg-[var(--color-surface)] hover:bg-[var(--color-accent)]/40 border border-dashed border-[var(--color-border-hairline)] text-[11px] font-bold text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>
                      {isAr
                        ? `فتح ساعة مبكراً (${formatTime12h(`${String(projection.startHour - 1).padStart(2, '0')}:00`, locale)})`
                        : `Open 1h earlier (${formatTime12h(`${String(projection.startHour - 1).padStart(2, '0')}:00`, locale)})`}
                    </span>
                  </button>
                  <span className="text-[10.5px] text-[var(--color-ink-muted)]">
                    {isAr ? 'استقبال الحالات قبل الموعد أو بعده يتمدد تلقائياً' : 'Early & late arrivals expand timeline automatically'}
                  </span>
                </div>
              )}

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
                onBookFreeSegment={(seg) => openNewBookingModal(seg)}
              />

              {projection.endHour < 28 && (
                <div className="flex justify-start px-1 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setExtraLateHours((h) => h + 1)}
                    className="px-3 py-1 rounded-full bg-[var(--color-surface)] hover:bg-[var(--color-accent)]/40 border border-dashed border-[var(--color-border-hairline)] text-[11px] font-bold text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>
                      {(() => {
                        const nextH = projection.endHour + 1;
                        const label12 = formatTime12h(`${String(nextH % 24).padStart(2, '0')}:00`, locale);
                        const tag = nextH >= 24 ? ' (+1)' : '';
                        return isAr
                          ? `تمديد ساعة إضافية (${label12}${tag})`
                          : `Add 1h overtime (${label12}${tag})`;
                      })()}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Rail: Now in Room + Follow-up Case Brief + Waiting Door Queue */}
        <aside className="lg:col-span-4 space-y-4">
          <section className="rounded-[var(--radius-card)] glass-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--color-ink)] flex items-center gap-2">
                <Stethoscope className="w-4 h-4 text-[var(--color-primary-ink)]" />
                <span>{reg.inRoomNow}</span>
              </h2>
              {inRoomAppointment?.queueNumber && (
                <span className="px-2 py-0.5 rounded-full bg-[var(--color-ink)] text-[var(--color-accent)] text-[11px] font-mono font-bold">
                  #{inRoomAppointment.queueNumber}
                </span>
              )}
            </div>

            {inRoomAppointment ? (
              <div className="p-3.5 rounded-[16px] bg-[var(--color-brand-teal-soft)]/70 border border-[var(--color-status-info-border)] space-y-3">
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
                    className="px-3.5 py-2 rounded-[var(--radius-pill)] glass-dark text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-[0.96] transition-transform duration-150 ease-out"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{reg.finishAndCallNext}</span>
                  </button>

                  {inRoomAppointment.patientId && canAccessClinical && (
                    <Link
                      href={`/clinic/patients/${inRoomAppointment.patientId}`}
                      className="px-3.5 py-2 rounded-[var(--radius-pill)] pill-bevel text-xs font-bold text-[var(--color-ink)] inline-flex items-center gap-1 active:scale-[0.96] transition-transform duration-150 ease-out"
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
          <section className="rounded-[var(--radius-card)] glass-card p-4 space-y-3">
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
                    className={`p-3 rounded-[14px] transition-[background-color,box-shadow] duration-150 ease-out flex items-center justify-between gap-2 hover:bg-[var(--color-white)]/92 hover:shadow-[var(--shadow-lift)] hover:ring-2 hover:ring-[var(--color-primary)]/55 ${
                      a.isUrgent
                        ? 'bg-[var(--color-brand-coral-soft)]/70 border border-[var(--color-status-critical-border)] shadow-[var(--shadow-border)]'
                        : 'bg-[var(--color-white)]/55 border border-white/75 shadow-[var(--shadow-border)]'
                    }`}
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
                        className="px-2.5 py-1.5 rounded-[var(--radius-pill)] pill-bevel text-[11px] font-bold text-[var(--color-ink)] shrink-0 cursor-pointer hover:bg-[var(--color-accent)] active:scale-[0.96] transition-[transform,background-color] duration-150 ease-out"
                      >
                        {t.actArrive}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTransition(a.id, 'in_visit')}
                        className="px-3 py-1.5 rounded-[var(--radius-pill)] glass-dark text-[var(--color-white)] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer active:scale-[0.96] transition-transform duration-150 ease-out"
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

          {/* Direct Time Booking (works even for walk-ins, early arrivals, overtime, or before weekly hours are saved) */}
          <div className="p-3.5 rounded-[16px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--color-ink)]">
                {isAr ? 'حجز مباشر في وقت محدد' : 'Direct Booking at Specific Time'}
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--color-ink-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={bookingForm.customNextDay}
                  onChange={(e) =>
                    setBookingForm({ ...bookingForm, customNextDay: e.target.checked })
                  }
                />
                <span>{isAr ? 'بعد منتصف الليل (+١)' : 'After midnight (+1)'}</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
              <TimePicker
                value={bookingForm.customTime}
                locale={locale}
                onChange={(val) => setBookingForm({ ...bookingForm, customTime: val })}
              />
              <button
                type="button"
                disabled={
                  isBusy ||
                  !bookingForm.providerId ||
                  !bookingForm.contactName.trim() ||
                  !bookingForm.contactPhone.trim()
                }
                onClick={() => {
                  const baseMin = parseTimeToMinutes(bookingForm.customTime);
                  const absMin = bookingForm.customNextDay ? baseMin + 1440 : baseMin;
                  void submitBooking(cairoIsoForHourMin(dateKey, absMin), true);
                }}
                className="h-10 px-3.5 rounded-[12px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {isAr
                    ? `حجز مباشر (${formatTime12h(bookingForm.customTime, locale)})`
                    : `Book at ${formatTime12h(bookingForm.customTime, locale)}`}
                </span>
              </button>
            </div>
          </div>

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
                <div className="p-3 rounded-[12px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] space-y-2 text-xs">
                  <p className="font-bold text-[var(--color-ink)]">
                    {availability.blockedReason === 'no_hours'
                      ? isAr
                        ? 'لا توجد ساعات عمل محفوظة لهذا اليوم في الإعدادات — يمكنك ضبطها أو استخدام الحجز المباشر أعلاه.'
                        : 'No clinic working hours are configured for this weekday yet — set clinic hours or use Direct Booking above.'
                      : availability.blockedReason === 'day_off'
                        ? isAr
                          ? 'هذا اليوم محدد كإجازة — يمكنك استخدام الحجز المباشر أعلاه عند الضرورة.'
                          : 'This day is marked off — you can still use Direct Booking above.'
                        : availability.blockedReason === 'past'
                          ? isAr
                            ? 'لا يمكن عرض مواعيد مجدولة في تاريخ سابق — يمكنك الحجز المباشر أعلاه عند الحاجة.'
                            : 'Scheduled slots are unavailable for past dates — use Direct Booking above if needed.'
                          : availability.blockedReason === 'over_capacity'
                            ? isAr
                              ? 'وصل اليوم للحد الأقصى للسعة — استخدم الحجز المباشر أعلاه للتجاوز.'
                              : 'Daily capacity reached — use Direct Booking above to override.'
                            : t.noSlots}
                  </p>
                  {availability.blockedReason === 'no_hours' && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsBookingOpen(false);
                        openHoursPopover();
                      }}
                      className="px-3 py-1.5 rounded-[9px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-[11px] font-bold text-[var(--color-primary-ink)] cursor-pointer"
                    >
                      {isAr ? 'ضبط ساعات عمل اليوم الآن' : 'Set clinic hours now'}
                    </button>
                  )}
                </div>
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

          {bookingResult && !bookingResult.created && !bookingResult.needsOverride && (
            <div className="p-3 rounded-[12px] bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] text-xs font-bold">
              {bookingResult.reasons.includes('slot_taken')
                ? isAr
                  ? 'يوجد حجز آخر في نفس التوقيت بالضبط — جرّب وقتاً آخر أو حرّك الموعد من الجدول.'
                  : 'Another appointment already occupies that exact time slot.'
                : isAr
                  ? `تعذر إتمام الحجز (${bookingResult.reasons.join(', ')})`
                  : `Could not book (${bookingResult.reasons.join(', ')})`}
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

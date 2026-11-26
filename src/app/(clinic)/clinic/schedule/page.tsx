'use client';

/**
 * Service 1 Operations Hub — /clinic/schedule
 * Features:
 * - Polyclinic room selector
 * - 2D Vertical-Day (Hours) x Horizontal-Hour (60m proportional blocks) Timeline
 * - Drag-to-resize with Magnetic Auto-Ripple & Waterfall Overflow
 * - Quick AI Timeline Command Bar (breaks, shifts, compaction, urgent slots)
 * - System-First Wave-Locked Door Queue with Audited Overrides
 * - Visit Cycle Rules Manager (e.g. 1 Consult -> 2 Free Follow-ups -> New Cycle)
 * - Human-like AI Receptionist Bot Drawer
 * - Live Cash & Free Follow-up Reconciliation Ledger
 */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppFrame } from '@/components/primitives/AppFrame';
import { NotchHeader } from '@/components/primitives/NotchHeader';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { CircleButton } from '@/components/primitives/CircleButton';
import { LoadingSkeleton } from '@/components/state/LoadingSkeleton';
import { VerticalDayTimeline } from '@/components/registration/VerticalDayTimeline';
import { SmartBookingModal } from '@/components/registration/SmartBookingModal';
import { VisitCyclesModal } from '@/components/registration/VisitCyclesModal';
import { AIReceptionistDrawer } from '@/components/registration/AIReceptionistDrawer';
import { AddPatientSheet } from '@/components/forms/AddPatientSheet';
import {
  adjustDayBlockStartAction,
  borrowFromPreviousHourAction,
  checkInAndCollectPaymentAction,
  completeConsultationAndAdvanceQueueAction,
  executeTimelineAICommandAction,
  fetchPatientsAction,
  fetchRegistrationHubAction,
  moveDayBlockAction,
  overrideQueueWithAuditAction,
  resizeDayBlockAction,
  startConsultationFromTimelineAction,
} from '@/data/actions';
import type { Patient } from '@/data/types';
import {
  adjustBlockStartWithMagneticBorrow,
  borrowMinutesFromPreviousHour,
  buildVerticalDayGrid,
  computeCashLedger,
  computeSystemDoorQueue,
  moveBlock2DWithMagneticRipple,
  resizeBlockWithAutoRipple,
} from '@/modules/registration/scheduleEngine';
import type {
  ClinicDayBlock,
  FreeHourSegment,
  RegistrationHubSnapshot,
} from '@/modules/registration/types';
import { getDictionary, type Locale } from '@/i18n';
import {
  ArrowUpRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  FolderKanban,
  Languages,
  Layers,
  Lock,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  UserPlus,
  Wallet,
} from 'lucide-react';

export default function ClinicSchedulePage() {
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>('ar');
  const dict = getDictionary(locale);
  const reg = dict.registration;

  const [snapshot, setSnapshot] = useState<RegistrationHubSnapshot | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [activeClinicId, setActiveClinicId] = useState<string>('clinic-obgyn');
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const [commandInput, setCommandInput] = useState('');
  const [commandFeedback, setCommandFeedback] = useState<string | null>(null);

  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [bookingHour, setBookingHour] = useState<number>(18);
  const [bookingStartMin, setBookingStartMin] = useState<number | undefined>(undefined);

  const [isCyclesOpen, setIsCyclesOpen] = useState(false);
  const [isBotOpen, setIsBotOpen] = useState(false);
  const [isAddPatientOpen, setIsAddPatientOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchRegistrationHubAction(activeClinicId),
      fetchPatientsAction('recent', '', 100, 0),
    ])
      .then(([hubRes, pts]) => {
        if (cancelled) return;
        if (hubRes.success && hubRes.data) {
          setSnapshot(hubRes.data);
          setSelectedBlockId((prev) => prev || hubRes.data?.doorQueue.activeBlock?.id || null);
        }
        setPatients(pts);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeClinicId]);

  const applySnapshot = (next: RegistrationHubSnapshot) => {
    setSnapshot(next);
  };

  const applyOptimisticBlocks = (nextClinicBlocks: ClinicDayBlock[]) => {
    setSnapshot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        blocks: nextClinicBlocks,
        rows: buildVerticalDayGrid(
          nextClinicBlocks,
          prev.activeClinic.startHour,
          prev.activeClinic.endHour
        ),
        doorQueue: computeSystemDoorQueue(nextClinicBlocks, prev.currentHour),
        cashLedger: computeCashLedger(nextClinicBlocks),
      };
    });
  };

  const handleResizeBlock = async (blockId: string, newDurationMin: number) => {
    if (!snapshot) return;
    const optimistic = resizeBlockWithAutoRipple(
      snapshot.blocks,
      blockId,
      newDurationMin,
      snapshot.activeClinic.startHour,
      snapshot.activeClinic.endHour
    );
    applyOptimisticBlocks(optimistic);
    const res = await resizeDayBlockAction(blockId, newDurationMin, snapshot.activeClinic.id);
    if (res.success && res.data) applySnapshot(res.data);
  };

  const handleMoveBlock = async (blockId: string, targetHour: number, targetStartMin: number) => {
    if (!snapshot) return;
    const optimistic = moveBlock2DWithMagneticRipple(
      snapshot.blocks,
      blockId,
      targetHour * 60 + targetStartMin,
      snapshot.activeClinic.startHour,
      snapshot.activeClinic.endHour
    );
    applyOptimisticBlocks(optimistic);
    const res = await moveDayBlockAction(blockId, targetHour, targetStartMin, snapshot.activeClinic.id);
    if (res.success && res.data) applySnapshot(res.data);
  };

  const handleMoveBlock2D = async (blockId: string, targetAbsStartMin: number) => {
    if (!snapshot) return;
    const optimistic = moveBlock2DWithMagneticRipple(
      snapshot.blocks,
      blockId,
      targetAbsStartMin,
      snapshot.activeClinic.startHour,
      snapshot.activeClinic.endHour
    );
    applyOptimisticBlocks(optimistic);
    const targetHour = Math.floor(targetAbsStartMin / 60);
    const targetStartMin = ((targetAbsStartMin % 60) + 60) % 60;
    const res = await moveDayBlockAction(blockId, targetHour, targetStartMin, snapshot.activeClinic.id);
    if (res.success && res.data) applySnapshot(res.data);
  };

  const handleAdjustBlockStart = async (
    blockId: string,
    newAbsStartMin: number,
    mode: 'stretch_start' | 'shift_wave'
  ) => {
    if (!snapshot) return;
    const optimistic = adjustBlockStartWithMagneticBorrow(
      snapshot.blocks,
      blockId,
      newAbsStartMin,
      mode,
      snapshot.activeClinic.startHour,
      snapshot.activeClinic.endHour
    );
    applyOptimisticBlocks(optimistic);
    const res = await adjustDayBlockStartAction(
      blockId,
      newAbsStartMin,
      mode,
      snapshot.activeClinic.id
    );
    if (res.success && res.data) applySnapshot(res.data);
  };

  const handleBorrowFromPrevHour = async (targetHour: number, minutesToBorrow: number) => {
    if (!snapshot) return;
    const optimistic = borrowMinutesFromPreviousHour(
      snapshot.blocks,
      targetHour,
      minutesToBorrow,
      snapshot.activeClinic.startHour,
      snapshot.activeClinic.endHour
    );
    applyOptimisticBlocks(optimistic);
    const res = await borrowFromPreviousHourAction(
      targetHour,
      minutesToBorrow,
      snapshot.activeClinic.id
    );
    if (res.success && res.data) applySnapshot(res.data);
  };

  const handleBookFreeSegment = (seg: FreeHourSegment) => {
    setBookingHour(seg.hourSlot);
    setBookingStartMin(seg.startMin);
    setIsBookingOpen(true);
  };

  const handleRunCommand = async (cmd: string) => {
    if (!snapshot || !cmd.trim()) return;
    const res = await executeTimelineAICommandAction(cmd, snapshot.activeClinic.id);
    if (res.success && res.data) {
      applySnapshot(res.data.snapshot);
      setCommandFeedback(locale === 'ar' ? res.data.summaryAr : res.data.summaryEn);
      setCommandInput('');
    }
  };

  const handleFinishAndNext = async (blockId: string) => {
    if (!snapshot) return;
    const res = await completeConsultationAndAdvanceQueueAction(
      blockId,
      snapshot.activeClinic.id,
      true
    );
    if (res.success && res.data) {
      applySnapshot(res.data);
      if (res.data.doorQueue.activeBlock) {
        setSelectedBlockId(res.data.doorQueue.activeBlock.id);
      }
    }
  };

  const handleStartConsultation = async (blockId: string) => {
    if (!snapshot) return;
    const res = await startConsultationFromTimelineAction(blockId, snapshot.activeClinic.id);
    if (res.success && res.data) {
      applySnapshot(res.data);
      setSelectedBlockId(blockId);
    }
  };

  const handleCheckInAndPay = async (
    blockId: string,
    payment: 'paid_cash' | 'paid_wallet' | 'free_followup'
  ) => {
    if (!snapshot) return;
    const res = await checkInAndCollectPaymentAction(blockId, payment, snapshot.activeClinic.id);
    if (res.success && res.data) applySnapshot(res.data);
  };

  const handleAuditedOverride = async (block: ClinicDayBlock) => {
    if (!snapshot) return;
    const reason = window.prompt(reg.overrideReasonPrompt);
    if (!reason || !reason.trim()) return;
    const res = await overrideQueueWithAuditAction(
      block.id,
      reason.trim(),
      'Receptionist / Doctor',
      snapshot.activeClinic.id
    );
    if (res.success && res.data) {
      applySnapshot(res.data);
      setSelectedBlockId(block.id);
    }
  };

  const selectedBlock =
    snapshot?.blocks.find((b) => b.id === selectedBlockId) ||
    snapshot?.doorQueue.activeBlock ||
    null;

  return (
    <div dir={locale === 'ar' ? 'rtl' : 'ltr'} className="w-full min-h-[100dvh] flex flex-col">
      <AppFrame>
        <NotchHeader
          title={reg.scheduleTitle}
          onClose={() => router.push('/clinic')}
          closeAriaLabel={dict.common.back}
          controls={
            <div className="flex flex-wrap items-center gap-2">
              {/* Service Switcher Pills (Service 2 EHR vs Service 1 Clinic Ops) */}
              <div className="inline-flex items-center p-0.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/25">
                <Link
                  href="/clinic"
                  className="px-3 py-1 rounded-[var(--radius-pill)] text-xs font-semibold text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] inline-flex items-center gap-1.5"
                >
                  <FolderKanban className="w-3.5 h-3.5" />
                  <span>{reg.serviceEhrLabel}</span>
                </Link>
                <span className="px-3 py-1 rounded-[var(--radius-pill)] text-xs font-bold bg-[var(--color-ink)] text-[var(--color-white)] inline-flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>{reg.serviceOpsLabel}</span>
                </span>
              </div>

              <button
                type="button"
                onClick={() => setIsAddPatientOpen(true)}
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] hover:bg-[var(--color-white)] border border-[var(--color-ink-soft)]/30 text-xs font-semibold text-[var(--color-ink)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{dict.common.addPatient}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsCyclesOpen(true)}
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] hover:bg-[var(--color-white)] border border-[var(--color-ink-soft)]/30 text-xs font-semibold text-[var(--color-ink)] inline-flex items-center gap-1.5 cursor-pointer"
                data-testid="visit-cycles-btn"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{reg.visitCyclesBtn}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsBotOpen(true)}
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-ink)]/25 text-xs font-bold text-[var(--color-ink)] inline-flex items-center gap-1.5 shadow-2xs hover:bg-[var(--color-surface)] cursor-pointer"
                data-testid="ai-bot-btn"
              >
                <Bot className="w-3.5 h-3.5" />
                <span>{reg.aiBotBtn}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (snapshot) {
                    setBookingHour(snapshot.currentHour);
                    setBookingStartMin(undefined);
                    setIsBookingOpen(true);
                  }
                }}
                className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-accent)] text-[var(--color-ink)] text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs hover:opacity-95 cursor-pointer"
                data-testid="new-booking-btn"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>{reg.newBooking}</span>
              </button>

              <CircleButton
                size="sm"
                icon={<Languages className="w-3.5 h-3.5" />}
                label={dict.doctorMenu.language}
                onClick={() => setLocale((prev) => (prev === 'ar' ? 'en' : 'ar'))}
              />
            </div>
          }
        />

        <main className="flex-1 p-3.5 sm:p-5 overflow-y-auto space-y-4">
          {isLoading || !snapshot ? (
            <LoadingSkeleton />
          ) : (
            <>
              {/* Polyclinic Room Switcher + AI Quick Command Bar */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {/* Clinic Rooms */}
                <div className="flex flex-wrap items-center gap-2">
                  {snapshot.clinics.map((c) => {
                    const active = c.id === snapshot.activeClinic.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setIsLoading(true);
                          setSelectedBlockId(null);
                          setActiveClinicId(c.id);
                        }}
                        className={`px-3.5 py-1.5 rounded-[var(--radius-pill)] text-xs font-bold border transition-all cursor-pointer ${
                          active
                            ? 'bg-[var(--color-ink)] text-[var(--color-white)] border-[var(--color-ink)] shadow-xs'
                            : 'bg-[var(--color-white)] text-[var(--color-ink)] border-[var(--color-ink-soft)]/30 hover:bg-[var(--color-surface)]'
                        }`}
                      >
                        {locale === 'ar' ? `${c.specialtyAr} · ${c.doctorNameAr}` : `${c.specialtyEn} · ${c.doctorNameEn}`}
                      </button>
                    );
                  })}
                </div>

                {/* Quick AI Timeline Customization Bar */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleRunCommand(commandInput);
                  }}
                  className="flex flex-wrap items-center gap-2 flex-1 lg:max-w-2xl justify-end"
                >
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-ink-soft)]/35 flex-1 min-w-[220px]">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--color-ink)] shrink-0" />
                    <input
                      type="text"
                      value={commandInput}
                      onChange={(e) => setCommandInput(e.target.value)}
                      placeholder={reg.aiCommandPlaceholder}
                      className="bg-transparent border-none outline-none text-xs w-full text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-0.5 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-[11px] font-bold cursor-pointer shrink-0"
                    >
                      {reg.aiApplyBtn}
                    </button>
                  </div>
                </form>
              </div>

              {/* Quick 1-click Timeline Adjustment Chips */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: reg.presetPrayerBreak, cmd: locale === 'ar' ? 'بريك صلاة 15 دقيقة' : 'prayer break 15m' },
                    { label: reg.presetShift15, cmd: locale === 'ar' ? 'أخر المواعيد 15 دقيقة' : 'shift 15m' },
                    { label: reg.presetCompact, cmd: locale === 'ar' ? 'ضغط الفجوات' : 'compact' },
                    { label: reg.presetUrgent, cmd: locale === 'ar' ? 'حالة طوارئ 15 دقيقة' : 'urgent 15m' },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => handleRunCommand(preset.cmd)}
                      className="px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-surface)] hover:bg-[var(--color-white)] border border-[var(--color-ink-soft)]/30 text-[11px] font-semibold text-[var(--color-ink)] cursor-pointer transition-colors"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {commandFeedback && (
                  <span className="text-[11px] font-bold text-[var(--color-ink)] px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-accent)]/50">
                    {commandFeedback}
                  </span>
                )}
              </div>

              {/* 1. CENTERPIECE: 2D VERTICAL-DAY x HORIZONTAL-HOUR CUSTOMIZABLE TIMELINE */}
              <ModuleCard
                title={locale === 'ar' ? snapshot.activeClinic.nameAr : snapshot.activeClinic.nameEn}
                badge={
                  <span className="text-[11px] px-2.5 py-0.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] font-mono font-bold text-[var(--color-ink)]">
                    {snapshot.dateKey}
                  </span>
                }
              >
                <VerticalDayTimeline
                  allBlocks={snapshot.blocks}
                  rows={snapshot.rows}
                  startHour={snapshot.activeClinic.startHour}
                  endHour={snapshot.activeClinic.endHour}
                  currentHour={snapshot.currentHour}
                  selectedBlockId={selectedBlock?.id || null}
                  locale={locale}
                  onSelectBlock={(b) => setSelectedBlockId(b.id)}
                  onResizeBlock={handleResizeBlock}
                  onMoveBlock={handleMoveBlock}
                  onMoveBlock2D={handleMoveBlock2D}
                  onAdjustBlockStart={handleAdjustBlockStart}
                  onBorrowFromPrevHour={handleBorrowFromPrevHour}
                  onBookFreeSegment={handleBookFreeSegment}
                />
              </ModuleCard>

              {/* 2. BOTTOM 3 OPERATIONAL CARDS */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Card 1: System Door Queue (Wave-Locked) */}
                <div className="lg:col-span-5">
                  <ModuleCard
                    title={reg.doorQueueTitle}
                    badge={
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--color-accent)] font-mono font-bold text-[var(--color-ink)]">
                        {snapshot.doorQueue.waitingQueue.length}
                      </span>
                    }
                  >
                    <div className="space-y-3 mt-2">
                      {/* Active In-Room Patient */}
                      {snapshot.doorQueue.activeBlock ? (
                        <div className="p-3.5 rounded-[var(--radius-lg)] bg-[var(--color-accent)]/40 border border-[var(--color-ink)]/30 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)]">
                              {reg.inRoomNow} · {snapshot.doorQueue.activeBlock.queueCode}
                            </span>
                            <span className="text-xs font-mono font-bold text-[var(--color-ink)]">
                              {snapshot.doorQueue.activeBlock.durationMin}m
                            </span>
                          </div>
                          <div>
                            <h4 className="font-bold text-sm text-[var(--color-ink)]">
                              {snapshot.doorQueue.activeBlock.patientName}
                            </h4>
                            <p className="text-xs text-[var(--color-ink-muted)]">
                              {locale === 'ar'
                                ? snapshot.doorQueue.activeBlock.stepLabelAr
                                : snapshot.doorQueue.activeBlock.stepLabelEn}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => handleFinishAndNext(snapshot.doorQueue.activeBlock!.id)}
                              className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
                              data-testid="finish-call-next-btn"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{reg.finishAndCallNext}</span>
                            </button>
                            {snapshot.doorQueue.activeBlock.patientId && (
                              <Link
                                href={`/clinic/patients/${snapshot.doorQueue.activeBlock.patientId}`}
                                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-ink-soft)]/35 text-xs font-bold text-[var(--color-ink)] inline-flex items-center gap-1"
                              >
                                <span>{reg.openClinicalEhr}</span>
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </Link>
                            )}
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-[var(--color-ink-muted)] italic">
                          {locale === 'ar' ? 'الغرفة جاهزة لاستقبال المريض التالي' : 'Consultation room ready for next patient'}
                        </p>
                      )}

                      {/* Waiting Queue (Ready in Current Wave) */}
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-bold text-[var(--color-ink-muted)] block">
                          {reg.waitingWaveTitle}
                        </span>
                        {snapshot.doorQueue.waitingQueue.length === 0 ? (
                          <p className="text-xs text-[var(--color-ink-muted)] py-2">
                            {locale === 'ar' ? 'لا يوجد مرضى في الانتظار حالياً' : 'No arrived patients waiting in this wave'}
                          </p>
                        ) : (
                          snapshot.doorQueue.waitingQueue.map((w) => (
                            <div
                              key={w.id}
                              className="p-2.5 rounded-[var(--radius-md)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/25 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-[var(--color-white)]">
                                    {w.queueCode}
                                  </span>
                                  <span className="text-xs font-bold text-[var(--color-ink)] truncate">
                                    {w.patientName}
                                  </span>
                                </div>
                                <span className="text-[11px] text-[var(--color-ink-muted)] block truncate">
                                  {locale === 'ar' ? w.stepLabelAr : w.stepLabelEn}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleStartConsultation(w.id)}
                                className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                              >
                                <Play className="w-3 h-3" />
                                <span>{reg.startConsultation}</span>
                              </button>
                            </div>
                          ))
                        )}
                      </div>

                      {/* Wave-Locked Early Arrivals */}
                      {snapshot.doorQueue.earlyHeldQueue.length > 0 && (
                        <div className="space-y-1.5 pt-2 border-t border-[var(--color-ink-soft)]/20">
                          <span className="text-[11px] font-bold text-[var(--color-status-warning)] inline-flex items-center gap-1">
                            <Lock className="w-3 h-3" />
                            <span>{reg.earlyHeldTitle}</span>
                          </span>
                          {snapshot.doorQueue.earlyHeldQueue.map((eh) => (
                            <div
                              key={eh.id}
                              className="p-2.5 rounded-[var(--radius-md)] bg-[var(--color-status-warning)]/15 border border-[var(--color-status-warning)]/40 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-[var(--color-ink)] truncate">
                                  {eh.queueCode} · {eh.patientName}
                                </div>
                                <span className="text-[10px] text-[var(--color-ink-muted)] block">
                                  {eh.hourSlot > 12 ? `${eh.hourSlot - 12}:00 PM` : `${eh.hourSlot}:00`}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleAuditedOverride(eh)}
                                className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-ink-soft)]/40 text-[10px] font-bold text-[var(--color-ink)] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                              >
                                <ShieldAlert className="w-3 h-3" />
                                <span>{reg.overrideBtn}</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </ModuleCard>
                </div>

                {/* Card 2: Selected Slot & Cash Desk */}
                <div className="lg:col-span-4">
                  <ModuleCard title={reg.selectedBlockTitle}>
                    {!selectedBlock ? (
                      <p className="text-xs text-[var(--color-ink-muted)] py-4">
                        {reg.noBlockSelected}
                      </p>
                    ) : (
                      <div className="space-y-3 mt-2">
                        <div className="p-3 rounded-[var(--radius-lg)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/25 space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-bold">{selectedBlock.queueCode}</span>
                            <span className="font-mono font-bold">
                              {selectedBlock.hourSlot > 12
                                ? `${selectedBlock.hourSlot - 12}:${String(selectedBlock.startMin).padStart(2, '0')} PM`
                                : `${selectedBlock.hourSlot}:${String(selectedBlock.startMin).padStart(2, '0')}`}{' '}
                              ({selectedBlock.durationMin}m)
                            </span>
                          </div>
                          <h4 className="font-bold text-sm text-[var(--color-ink)]">
                            {selectedBlock.patientName}
                          </h4>
                          {selectedBlock.guardianName && (
                            <span className="text-[11px] text-[var(--color-ink-muted)] block">
                              {reg.dependentBadge.replace('{name}', selectedBlock.guardianName)}
                            </span>
                          )}
                          <div className="flex items-center justify-between pt-1 text-xs">
                            <span className="font-semibold text-[var(--color-ink)]">
                              {locale === 'ar' ? selectedBlock.stepLabelAr : selectedBlock.stepLabelEn}
                            </span>
                            <span className="font-mono font-bold">
                              {selectedBlock.feeEgp === 0 ? reg.freeFollowup : `${selectedBlock.feeEgp} EGP`}
                            </span>
                          </div>
                        </div>

                        {/* Check-in & Cash Actions */}
                        {selectedBlock.kind !== 'break' && (
                          <div className="flex flex-wrap gap-2">
                            {selectedBlock.feeEgp > 0 ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleCheckInAndPay(selectedBlock.id, 'paid_cash')}
                                  className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Wallet className="w-3.5 h-3.5" />
                                  <span>{reg.collectCash}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCheckInAndPay(selectedBlock.id, 'paid_wallet')}
                                  className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs font-semibold text-[var(--color-ink)] cursor-pointer"
                                >
                                  {reg.collectWallet}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleCheckInAndPay(selectedBlock.id, 'free_followup')}
                                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold cursor-pointer"
                              >
                                {reg.confirmArrival}
                              </button>
                            )}

                            {selectedBlock.patientId && (
                              <Link
                                href={`/clinic/patients/${selectedBlock.patientId}`}
                                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-accent)] text-[var(--color-ink)] text-xs font-bold inline-flex items-center gap-1"
                              >
                                <span>{reg.openClinicalEhr}</span>
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </Link>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </ModuleCard>
                </div>

                {/* Card 3: Today's Cash Drawer & Audit Summary */}
                <div className="lg:col-span-3">
                  <ModuleCard title={reg.cashDrawerTitle}>
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <div className="p-2.5 rounded-[var(--radius-md)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/20">
                        <span className="text-[10px] text-[var(--color-ink-muted)] block">
                          {reg.totalCashCollected}
                        </span>
                        <span className="text-base font-bold font-mono text-[var(--color-ink)]">
                          {snapshot.cashLedger.paidCashTotal} EGP
                        </span>
                      </div>
                      <div className="p-2.5 rounded-[var(--radius-md)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/20">
                        <span className="text-[10px] text-[var(--color-ink-muted)] block">
                          {reg.freeFollowupsCount}
                        </span>
                        <span className="text-base font-bold font-mono text-[var(--color-ink)]">
                          {snapshot.cashLedger.freeFollowupsCount}
                        </span>
                      </div>
                      <div className="p-2.5 rounded-[var(--radius-md)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/20">
                        <span className="text-[10px] text-[var(--color-ink-muted)] block">
                          {reg.walletCollected}
                        </span>
                        <span className="text-base font-bold font-mono text-[var(--color-ink)]">
                          {snapshot.cashLedger.paidWalletTotal} EGP
                        </span>
                      </div>
                      <div className="p-2.5 rounded-[var(--radius-md)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/20">
                        <span className="text-[10px] text-[var(--color-ink-muted)] block">
                          {reg.pendingCash}
                        </span>
                        <span className="text-base font-bold font-mono text-[var(--color-ink)]">
                          {snapshot.cashLedger.unpaidTotal} EGP
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-[var(--color-ink-soft)]/20 space-y-1.5">
                      <span className="text-[11px] font-bold text-[var(--color-ink)] block">
                        {reg.overrideAuditsTitle} ({snapshot.overrides.length})
                      </span>
                      {snapshot.overrides.length === 0 ? (
                        <p className="text-[11px] text-[var(--color-ink-muted)]">{reg.noOverrides}</p>
                      ) : (
                        snapshot.overrides.slice(0, 3).map((ov) => (
                          <div
                            key={ov.id}
                            className="text-[11px] p-2 rounded bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/20"
                          >
                            <span className="font-bold text-[var(--color-ink)] block truncate">
                              {ov.patientName}
                            </span>
                            <span className="text-[var(--color-ink-muted)] block truncate">
                              {ov.reason}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </ModuleCard>
                </div>
              </div>
            </>
          )}
        </main>

        {/* Modals & Drawers */}
        {snapshot && (
          <>
            <SmartBookingModal
              key={`${snapshot.activeClinic.id}-${bookingHour}-${bookingStartMin ?? 'auto'}-${isBookingOpen ? 'open' : 'closed'}`}
              isOpen={isBookingOpen}
              onClose={() => setIsBookingOpen(false)}
              clinic={snapshot.activeClinic}
              tracks={snapshot.tracks}
              patients={patients}
              initialHourSlot={bookingHour}
              initialStartMin={bookingStartMin}
              locale={locale}
              onBooked={applySnapshot}
            />

            <VisitCyclesModal
              isOpen={isCyclesOpen}
              onClose={() => setIsCyclesOpen(false)}
              clinic={snapshot.activeClinic}
              tracks={snapshot.tracks}
              locale={locale}
              onSaved={applySnapshot}
            />

            <AIReceptionistDrawer
              isOpen={isBotOpen}
              onClose={() => setIsBotOpen(false)}
              clinic={snapshot.activeClinic}
              locale={locale}
              onScheduleUpdated={applySnapshot}
            />
          </>
        )}

        <AddPatientSheet
          isOpen={isAddPatientOpen}
          onClose={() => setIsAddPatientOpen(false)}
          onSuccess={(newPt) => setPatients((prev) => [newPt, ...prev])}
        />
      </AppFrame>
    </div>
  );
}

'use client';

import React, { useMemo, useRef, useState } from 'react';
import { clsx } from 'clsx';
import {
  Clock,
  Coffee,
  AlertTriangle,
  BriefcaseMedical,
  Plus,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Minus,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  adjustBlockStartWithMagneticBorrow,
  buildVerticalDayGrid,
  moveBlock2DWithMagneticRipple,
  resizeBlockWithAutoRipple,
} from '@/modules/registration/scheduleEngine';
import type {
  ClinicDayBlock,
  FreeHourSegment,
  HourTimelineRow,
  TimelineBlockSlice,
} from '@/modules/registration/types';
import type { Locale } from '@/i18n';
import { getDictionary } from '@/i18n';

export interface VerticalDayTimelineProps {
  allBlocks: ClinicDayBlock[];
  rows: HourTimelineRow[];
  startHour: number;
  endHour: number;
  currentHour: number;
  selectedBlockId: string | null;
  locale: Locale;
  onSelectBlock: (block: ClinicDayBlock) => void;
  onResizeBlock: (blockId: string, newDurationMin: number) => void;
  onMoveBlock: (blockId: string, targetHour: number, targetStartMin: number) => void;
  onMoveBlock2D?: (blockId: string, targetAbsStartMin: number) => void;
  onAdjustBlockStart: (
    blockId: string,
    newAbsStartMin: number,
    mode: 'stretch_start' | 'shift_wave'
  ) => void;
  onBorrowFromPrevHour: (targetHour: number, minutesToBorrow: number) => void;
  onBookFreeSegment: (segment: FreeHourSegment) => void;
}

interface ActiveDragSession {
  mode: 'move_2d' | 'resize_start' | 'resize_end';
  block: ClinicDayBlock;
  pointerX: number;
  pointerY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  cardWidthPx: number;
  cardHeightPx: number;
  snappedAbsStart: number;
  snappedDurationMin: number;
  previewBlocks: ClinicDayBlock[];
}

function formatHourLabel(hour: number, locale: Locale): string {
  const h24 = ((hour % 24) + 24) % 24;
  const h12 = h24 > 12 ? h24 - 12 : h24 === 0 ? 12 : h24;
  const suffix = h24 >= 12 ? (locale === 'ar' ? 'م' : 'PM') : locale === 'ar' ? 'ص' : 'AM';
  const nextDayTag = hour >= 24 ? ' (+1)' : '';
  return `${h12}:00 ${suffix}${nextDayTag}`;
}

function formatAbsTime(absMin: number, locale: Locale): string {
  const rawHour = Math.floor(absMin / 60);
  const h = ((rawHour % 24) + 24) % 24;
  const m = ((absMin % 60) + 60) % 60;
  const h12 = h > 12 ? h - 12 : h === 0 ? 12 : h;
  const suffix = h >= 12 ? (locale === 'ar' ? 'م' : 'PM') : locale === 'ar' ? 'ص' : 'AM';
  const nextDayTag = rawHour >= 24 ? ' (+1)' : '';
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}${nextDayTag}`;
}

export function VerticalDayTimeline({
  allBlocks,
  rows,
  startHour,
  endHour,
  currentHour,
  selectedBlockId,
  locale,
  onSelectBlock,
  onResizeBlock,
  onMoveBlock,
  onMoveBlock2D,
  onAdjustBlockStart,
  onBorrowFromPrevHour,
  onBookFreeSegment,
}: VerticalDayTimelineProps) {
  const dict = getDictionary(locale);
  const reg = dict.registration;
  const isRtl = locale === 'ar';

  const trackRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [dragSession, setDragSession] = useState<ActiveDragSession | null>(null);

  const displayedRows = useMemo(() => {
    if (!dragSession) return rows;
    return buildVerticalDayGrid(dragSession.previewBlocks, startHour, endHour);
  }, [dragSession, rows, startHour, endHour]);

  const findHoveredHour = (clientY: number, fallbackHour: number): number => {
    const entries = Object.entries(trackRefs.current)
      .filter(([, el]) => el != null)
      .map(([h, el]) => ({ hour: Number(h), rect: el!.getBoundingClientRect() }))
      .sort((a, b) => a.hour - b.hour);

    if (entries.length === 0) return fallbackHour;
    if (clientY <= entries[0].rect.top) return entries[0].hour;
    if (clientY >= entries[entries.length - 1].rect.bottom) {
      return entries[entries.length - 1].hour;
    }

    let bestHour = fallbackHour;
    let bestDist = Infinity;
    for (const item of entries) {
      if (clientY >= item.rect.top && clientY <= item.rect.bottom) {
        return item.hour;
      }
      const center = (item.rect.top + item.rect.bottom) / 2;
      const dist = Math.abs(clientY - center);
      if (dist < bestDist) {
        bestDist = dist;
        bestHour = item.hour;
      }
    }
    return bestHour;
  };

  const handleCardPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    block: ClinicDayBlock,
    slice: TimelineBlockSlice,
    hourSlot: number
  ) => {
    // Only primary mouse button or touch
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;

    const canCustomize = block.queueStatus !== 'completed' || block.kind === 'break';
    if (!canCustomize) {
      onSelectBlock(block);
      return;
    }

    const cardRect = e.currentTarget.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const grabOffsetX = e.clientX - cardRect.left;
    const grabOffsetY = e.clientY - cardRect.top;

    // Where inside this block (in minutes) the user grabbed
    const trackEl = trackRefs.current[hourSlot];
    const trackWidth = trackEl ? trackEl.getBoundingClientRect().width : 600;
    const distFromInlineStartPx = isRtl ? cardRect.right - e.clientX : e.clientX - cardRect.left;
    const priorSliceOffsetMin = slice.isContinuationFromPrev
      ? slice.sliceStartMin + (block.hourSlot * 60 + block.startMin < hourSlot * 60
          ? hourSlot * 60 - (block.hourSlot * 60 + block.startMin)
          : 0)
      : 0;
    const grabMinOffset =
      priorSliceOffsetMin + (distFromInlineStartPx / Math.max(200, trackWidth)) * 60;

    let hasActivated = false;
    let latestAbsStart = block.hourSlot * 60 + block.startMin;

    const computeAbsStartFromPointer = (clientX: number, clientY: number): number => {
      const hoveredHour = findHoveredHour(clientY, hourSlot);
      const rowTrack = trackRefs.current[hoveredHour] || trackEl;
      const rowRect = rowTrack?.getBoundingClientRect();
      if (!rowRect) return latestAbsStart;
      const relPx = isRtl ? rowRect.right - clientX : clientX - rowRect.left;
      const rawMinInRow = (relPx / Math.max(200, rowRect.width)) * 60 - grabMinOffset;
      const candidateAbs = Math.round((hoveredHour * 60 + rawMinInRow) / 5) * 5;
      return Math.max(startHour * 60, Math.min((endHour + 1) * 60 - 5, candidateAbs));
    };

    const handleMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!hasActivated && Math.hypot(dx, dy) < 5) {
        return;
      }
      hasActivated = true;

      const candidateAbs = computeAbsStartFromPointer(moveEv.clientX, moveEv.clientY);
      latestAbsStart = candidateAbs;

      setDragSession((prev) => {
        const shouldRecompute = !prev || prev.snappedAbsStart !== candidateAbs;
        const nextPreview = shouldRecompute
          ? moveBlock2DWithMagneticRipple(allBlocks, block.id, candidateAbs, startHour, endHour)
          : prev.previewBlocks;
        const movedTarget = nextPreview.find((b) => b.id === block.id) || block;
        return {
          mode: 'move_2d',
          block,
          pointerX: moveEv.clientX,
          pointerY: moveEv.clientY,
          grabOffsetX,
          grabOffsetY,
          cardWidthPx: Math.min(260, Math.max(120, cardRect.width)),
          cardHeightPx: cardRect.height,
          snappedAbsStart: movedTarget.hourSlot * 60 + movedTarget.startMin,
          snappedDurationMin: movedTarget.durationMin,
          previewBlocks: nextPreview,
        };
      });
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);

      if (!hasActivated) {
        onSelectBlock(block);
        return;
      }

      setDragSession(null);
      const origAbs = block.hourSlot * 60 + block.startMin;
      if (latestAbsStart !== origAbs) {
        if (onMoveBlock2D) {
          onMoveBlock2D(block.id, latestAbsStart);
        } else {
          onMoveBlock(block.id, Math.floor(latestAbsStart / 60), latestAbsStart % 60);
        }
      }
      onSelectBlock(block);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const startEndResizeDrag = (
    e: React.PointerEvent<HTMLButtonElement>,
    block: ClinicDayBlock,
    hourSlot: number
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const trackEl = trackRefs.current[hourSlot];
    const trackWidth = trackEl ? trackEl.getBoundingClientRect().width : 600;
    const startX = e.clientX;
    const initialDur = block.durationMin;
    let latestDur = initialDur;

    const handleMove = (moveEvent: PointerEvent) => {
      const rawDelta = moveEvent.clientX - startX;
      const directionalDelta = isRtl ? -rawDelta : rawDelta;
      const deltaMin = Math.round(((directionalDelta / Math.max(200, trackWidth)) * 60) / 5) * 5;
      const nextDur = Math.max(5, Math.min(120, initialDur + deltaMin));
      latestDur = nextDur;

      setDragSession((prev) => {
        const shouldRecompute = !prev || prev.snappedDurationMin !== nextDur;
        const nextPreview = shouldRecompute
          ? resizeBlockWithAutoRipple(allBlocks, block.id, nextDur, startHour, endHour)
          : prev.previewBlocks;
        return {
          mode: 'resize_end',
          block,
          pointerX: moveEvent.clientX,
          pointerY: moveEvent.clientY,
          grabOffsetX: 0,
          grabOffsetY: 0,
          cardWidthPx: 0,
          cardHeightPx: 0,
          snappedAbsStart: block.hourSlot * 60 + block.startMin,
          snappedDurationMin: nextDur,
          previewBlocks: nextPreview,
        };
      });
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      setDragSession(null);
      if (latestDur !== block.durationMin) {
        onResizeBlock(block.id, latestDur);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const startHeadDrag = (
    e: React.PointerEvent<HTMLButtonElement>,
    block: ClinicDayBlock,
    hourSlot: number
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const trackEl = trackRefs.current[hourSlot];
    const trackWidth = trackEl ? trackEl.getBoundingClientRect().width : 600;
    const startX = e.clientX;
    const origAbsStart = block.hourSlot * 60 + block.startMin;
    let latestAbsStart = origAbsStart;

    const handleMove = (moveEvent: PointerEvent) => {
      const rawDelta = moveEvent.clientX - startX;
      const directionalDelta = isRtl ? -rawDelta : rawDelta;
      const deltaMin = Math.round(((directionalDelta / Math.max(200, trackWidth)) * 60) / 5) * 5;
      const candidateAbs = Math.max(startHour * 60, origAbsStart + deltaMin);
      latestAbsStart = candidateAbs;

      setDragSession((prev) => {
        const shouldRecompute = !prev || prev.snappedAbsStart !== candidateAbs;
        const nextPreview = shouldRecompute
          ? adjustBlockStartWithMagneticBorrow(
              allBlocks,
              block.id,
              candidateAbs,
              'stretch_start',
              startHour,
              endHour
            )
          : prev.previewBlocks;
        const updatedTarget = nextPreview.find((b) => b.id === block.id) || block;
        return {
          mode: 'resize_start',
          block,
          pointerX: moveEvent.clientX,
          pointerY: moveEvent.clientY,
          grabOffsetX: 0,
          grabOffsetY: 0,
          cardWidthPx: 0,
          cardHeightPx: 0,
          snappedAbsStart: updatedTarget.hourSlot * 60 + updatedTarget.startMin,
          snappedDurationMin: updatedTarget.durationMin,
          previewBlocks: nextPreview,
        };
      });
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      setDragSession(null);
      if (latestAbsStart !== origAbsStart) {
        onAdjustBlockStart(block.id, latestAbsStart, 'stretch_start');
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const getBlockSurfaceClass = (b: ClinicDayBlock, isSelected: boolean) => {
    const ring = isSelected
      ? 'ring-2 ring-[var(--color-primary)]/50 shadow-[var(--shadow-lift)] z-20'
      : 'shadow-2xs hover:shadow-xs';
    if (b.kind === 'break') {
      return `bg-[var(--color-surface)] border border-dashed border-[var(--color-border-hairline)] text-[var(--color-ink-muted)] ${ring}`;
    }
    if (b.queueStatus === 'in_progress') {
      return `bg-[var(--color-accent)] border border-[var(--color-primary-border)] text-[var(--color-ink)] ${ring}`;
    }
    if (b.kind === 'urgent') {
      return `bg-[var(--color-status-critical-soft)] border border-[var(--color-status-critical-border)] text-[var(--color-status-critical-ink)] ${ring}`;
    }
    if (b.queueStatus === 'arrived') {
      return `bg-[var(--color-status-success-soft)] border border-[var(--color-status-success-border)] text-[var(--color-status-success-ink)] ${ring}`;
    }
    if (b.queueStatus === 'early_arrival') {
      return `bg-[var(--color-status-warning-soft)] border border-[var(--color-status-warning-border)] text-[var(--color-status-warning-ink)] ${ring}`;
    }
    if (b.queueStatus === 'completed') {
      return `bg-[var(--color-surface)] border border-[var(--color-border-grid)] text-[var(--color-ink-muted)] opacity-85 ${ring}`;
    }
    if (b.kind === 'medical_rep') {
      return `bg-[var(--color-surface-muted)] border border-[var(--color-border-grid)] text-[var(--color-ink-muted)] ${ring}`;
    }
    return `bg-[var(--color-white)] border border-[var(--color-border-grid)] text-[var(--color-ink)] ${ring}`;
  };

  const getStatusChipText = (b: ClinicDayBlock) => {
    if (b.kind === 'break') return reg.breakStatus;
    if (b.queueStatus === 'in_progress') return reg.inRoomNow;
    if (b.queueStatus === 'arrived') return reg.readyOutside;
    if (b.queueStatus === 'early_arrival') return reg.earlyWaveLocked;
    if (b.queueStatus === 'completed') return reg.completedStatus;
    return reg.bookedStatus;
  };

  return (
    <div className="space-y-3 relative" data-testid="vertical-day-timeline">
      {/* Top Horizontal Minute Ruler (0m..60m) */}
      <div className="flex items-center gap-3 px-1">
        <div className="w-28 sm:w-32 shrink-0 text-[11px] font-bold text-[var(--color-ink-muted)] uppercase tracking-wider">
          {reg.hourWaveLabel}
        </div>
        <div className="flex-1 flex items-center justify-between text-[10px] font-mono font-semibold text-[var(--color-ink-muted)] px-1">
          <span>:00</span>
          <span>:15</span>
          <span>:30</span>
          <span>:45</span>
          <span>:60</span>
        </div>
      </div>

      {/* Vertical Hour Rows */}
      <div className="space-y-2.5">
        {displayedRows.map((row) => {
          const isCurrentHour = row.hourSlot === currentHour;

          type TimelineSegment =
            | { type: 'slice'; startMin: number; durationMin: number; slice: TimelineBlockSlice }
            | { type: 'free'; startMin: number; durationMin: number; free: FreeHourSegment };

          const segments: TimelineSegment[] = [
            ...row.slices.map((sl) => ({
              type: 'slice' as const,
              startMin: sl.sliceStartMin,
              durationMin: sl.sliceDurationMin,
              slice: sl,
            })),
            ...row.freeSegments.map((f) => ({
              type: 'free' as const,
              startMin: f.startMin,
              durationMin: f.durationMin,
              free: f,
            })),
          ].sort((a, b) => a.startMin - b.startMin);

          return (
            <div
              key={row.hourSlot}
              className={clsx(
                'flex flex-col sm:flex-row sm:items-stretch gap-2 sm:gap-3 p-2 rounded-[var(--radius-card)] transition-colors border',
                isCurrentHour
                  ? 'bg-[var(--color-white)] border-[var(--color-primary-border)] shadow-xs'
                  : 'bg-[var(--color-surface-raised)] border-[var(--color-border-grid)]'
              )}
              data-testid={`hour-row-${row.hourSlot}`}
            >
              {/* Left Hour Wave Label + Capacity Meter + 1-Click Borrow From Previous Hour */}
              <div className="w-full sm:w-32 shrink-0 flex sm:flex-col justify-between sm:justify-center gap-1 px-1.5">
                <div className="flex items-center gap-1.5">
                  {isCurrentHour && (
                    <span className="w-2 h-2 rounded-full bg-[var(--color-ink)] animate-pulse shrink-0" />
                  )}
                  <span className="text-xs sm:text-sm font-bold text-[var(--color-ink)] tracking-tight">
                    {formatHourLabel(row.hourSlot, locale)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono text-[var(--color-ink-muted)]">
                  <span>{reg.bookedMinOfHour.replace('{booked}', String(row.totalBookedMin))}</span>
                  {row.totalFreeMin >= 5 && (
                    <span className="px-1.5 py-0.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-[var(--color-ink)] font-semibold">
                      +{row.totalFreeMin}m
                    </span>
                  )}
                </div>

                {row.pullableFromPrevMin >= 5 && (
                  <button
                    type="button"
                    onClick={() => onBorrowFromPrevHour(row.hourSlot, row.pullableFromPrevMin)}
                    className="mt-0.5 px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--color-accent)]/55 hover:bg-[var(--color-accent)] text-[var(--color-ink)] text-[9.5px] font-bold text-start cursor-pointer transition-colors"
                    data-testid={`borrow-prev-btn-${row.hourSlot}`}
                  >
                    {reg.borrowPrevHourBtn.replace('{min}', String(row.pullableFromPrevMin))}
                  </button>
                )}
              </div>

              {/* True Proportional 60-Minute Horizontal Coordinate Track */}
              <div className="flex-1 overflow-x-auto">
                <div
                  ref={(el) => {
                    trackRefs.current[row.hourSlot] = el;
                  }}
                  className="relative h-[84px] min-w-[500px] rounded-[var(--radius-lg)] bg-[var(--color-surface)]/70 border border-[var(--color-border-hairline)]"
                >
                  {/* Background quarter-hour grid hairlines */}
                  <div className="pointer-events-none absolute inset-y-0 start-1/4 w-px bg-[var(--color-border-grid)]" />
                  <div className="pointer-events-none absolute inset-y-0 start-1/2 w-px bg-[var(--color-border-grid)]" />
                  <div className="pointer-events-none absolute inset-y-0 start-3/4 w-px bg-[var(--color-border-grid)]" />

                  {segments.map((seg, idx) => {
                    const leftPct = (seg.startMin / 60) * 100;
                    const widthPct = (seg.durationMin / 60) * 100;

                    if (seg.type === 'free') {
                      return (
                        <div
                          key={`free-${row.hourSlot}-${seg.startMin}-${idx}`}
                          style={{
                            insetInlineStart: `${leftPct}%`,
                            width: `${widthPct}%`,
                          }}
                          className="absolute inset-y-1 p-[2px] z-10 transition-[inset-inline-start,width] duration-150 ease-out motion-reduce:transition-none"
                        >
                          <button
                            type="button"
                            onClick={() => onBookFreeSegment(seg.free)}
                            className="w-full h-full rounded-[var(--radius-md)] border border-dashed border-[var(--color-ink-soft)]/70 bg-[var(--color-white)]/45 hover:bg-[var(--color-accent)]/35 hover:border-[var(--color-ink)]/50 transition-all flex items-center justify-center px-1 text-[10.5px] font-semibold text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer overflow-hidden"
                            data-testid={`free-slot-${row.hourSlot}-${seg.startMin}`}
                          >
                            <span className="inline-flex items-center gap-0.5 truncate">
                              <Plus className="w-3 h-3 shrink-0" />
                              <span className="truncate">
                                {seg.free.durationMin >= 10
                                  ? reg.freeSlotLabel.replace('{min}', String(seg.free.durationMin))
                                  : `${seg.free.durationMin}m`}
                              </span>
                            </span>
                          </button>
                        </div>
                      );
                    }

                    const sl = seg.slice;
                    const b = sl.block;
                    const isSelected = selectedBlockId === b.id;
                    const canCustomize = b.queueStatus !== 'completed' || b.kind === 'break';
                    const isBeingMoved2D =
                      dragSession?.mode === 'move_2d' && dragSession.block.id === b.id;
                    const stepLabel = locale === 'ar' ? b.stepLabelAr : b.stepLabelEn;
                    const isCompact = seg.durationMin < 12;

                    return (
                      <div
                        key={`${b.id}-${row.hourSlot}`}
                        style={{
                          insetInlineStart: `${leftPct}%`,
                          width: `${widthPct}%`,
                        }}
                        className={clsx(
                          'absolute inset-y-1 p-[2px] transition-[inset-inline-start,width] duration-150 ease-out motion-reduce:transition-none',
                          isSelected ? 'z-20' : 'z-10'
                        )}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onPointerDown={(e) => handleCardPointerDown(e, b, sl, row.hourSlot)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectBlock(b);
                            }
                          }}
                          title={`${b.patientName} · ${stepLabel} (${b.durationMin}m)`}
                          className={clsx(
                            'relative w-full h-full rounded-[var(--radius-md)] px-2.5 py-1 flex flex-col justify-between select-none overflow-hidden group touch-none',
                            canCustomize ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                            sl.isContinuationFromPrev && 'border-s-4 border-s-[var(--color-primary)]',
                            sl.spillsIntoNextMin > 0 && 'border-e-4 border-e-[var(--color-primary)]',
                            isBeingMoved2D
                              ? 'border-2 border-dashed border-[var(--color-primary)]/70 bg-[var(--color-accent)]/40 opacity-85'
                              : getBlockSurfaceClass(b, isSelected)
                          )}
                          data-testid={`timeline-block-${b.id}`}
                        >
                          {/* Wider Inline-Start Drag Handle (Stretch or Pull into Previous Hour) */}
                          {canCustomize && !sl.isContinuationFromPrev && (
                            <button
                              type="button"
                              onPointerDown={(e) => startHeadDrag(e, b, row.hourSlot)}
                              title={reg.shiftEarlierBtn}
                              aria-label={`Pull ${b.patientName} start earlier`}
                              className="absolute inset-y-0 start-0 w-3.5 rounded-s-[var(--radius-md)] flex items-center justify-center opacity-35 group-hover:opacity-100 hover:bg-[var(--color-ink)]/15 cursor-ew-resize transition-opacity z-20"
                            >
                              <GripVertical className="w-2.5 h-2.5" />
                            </button>
                          )}

                          {/* Top line: Queue code + duration */}
                          <div className="flex items-center justify-between gap-1 text-[10px]">
                            <span className="font-mono font-bold inline-flex items-center gap-0.5 truncate">
                              {b.kind === 'break' && <Coffee className="w-3 h-3 shrink-0" />}
                              {b.kind === 'urgent' && <AlertTriangle className="w-3 h-3 shrink-0" />}
                              {b.kind === 'medical_rep' && <BriefcaseMedical className="w-3 h-3 shrink-0" />}
                              {b.kind === 'cycle_step' && <Clock className="w-2.5 h-2.5 shrink-0 opacity-70" />}
                              <span className="truncate">{b.queueCode}</span>
                            </span>
                            {!isCompact && (
                              <span className="font-mono font-bold px-1 py-0.2 rounded-[var(--radius-pill)] bg-[var(--color-white)]/85 text-[var(--color-ink)] border border-[var(--color-ink-soft)]/25 shrink-0 text-[9px]">
                                {sl.isContinuationFromPrev || sl.spillsIntoNextMin > 0
                                  ? `${sl.sliceDurationMin}/${b.durationMin}m`
                                  : `${b.durationMin}m`}
                              </span>
                            )}
                          </div>

                          {/* Middle line: Patient Name & Cycle Step */}
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold truncate leading-tight">
                              <bdi dir="auto">{b.patientName}</bdi>
                            </div>
                            {!isCompact && (
                              <div className="text-[9.5px] opacity-85 truncate leading-tight">
                                {stepLabel}
                                {b.feeEgp > 0 && b.kind !== 'break' ? ` · ${b.feeEgp}` : ''}
                              </div>
                            )}
                          </div>

                          {/* Bottom line: Continuation badge or status & micro controls */}
                          <div className="flex items-center justify-between gap-1">
                            {sl.spillsIntoNextMin > 0 || sl.isContinuationFromPrev ? (
                              <span className="text-[8.5px] font-bold px-1 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] truncate">
                                {sl.isContinuationFromPrev
                                  ? reg.continuedFromPrevBadge.replace('{min}', String(sl.sliceDurationMin))
                                  : reg.spillsNextBadge.replace('{min}', String(sl.spillsIntoNextMin))}
                              </span>
                            ) : (
                              <span className="text-[9px] font-semibold truncate opacity-85">
                                {isCompact ? `${b.durationMin}m` : getStatusChipText(b)}
                              </span>
                            )}

                            {canCustomize && isSelected && !isBeingMoved2D && (
                              <div
                                className="flex items-center gap-0.5 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                                onPointerDown={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    onAdjustBlockStart(
                                      b.id,
                                      b.hourSlot * 60 + b.startMin - 10,
                                      'shift_wave'
                                    )
                                  }
                                  className="w-4 h-4 rounded-full bg-[var(--color-white)] border border-[var(--color-ink-soft)]/40 flex items-center justify-center hover:bg-[var(--color-surface)] cursor-pointer"
                                  title={reg.shiftEarlierBtn}
                                  aria-label={reg.shiftEarlierBtn}
                                >
                                  {isRtl ? (
                                    <ChevronRight className="w-2.5 h-2.5" />
                                  ) : (
                                    <ChevronLeft className="w-2.5 h-2.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onAdjustBlockStart(
                                      b.id,
                                      b.hourSlot * 60 + b.startMin + 10,
                                      'shift_wave'
                                    )
                                  }
                                  className="w-4 h-4 rounded-full bg-[var(--color-white)] border border-[var(--color-ink-soft)]/40 flex items-center justify-center hover:bg-[var(--color-surface)] cursor-pointer"
                                  title={reg.shiftLaterBtn}
                                  aria-label={reg.shiftLaterBtn}
                                >
                                  {isRtl ? (
                                    <ChevronLeft className="w-2.5 h-2.5" />
                                  ) : (
                                    <ChevronRight className="w-2.5 h-2.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onResizeBlock(b.id, Math.max(5, b.durationMin - 5))}
                                  className="w-4 h-4 rounded-full bg-[var(--color-white)] border border-[var(--color-ink-soft)]/40 flex items-center justify-center hover:bg-[var(--color-surface)] cursor-pointer"
                                  title="-5m"
                                  aria-label="Shorten 5 minutes"
                                >
                                  <Minus className="w-2.5 h-2.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onResizeBlock(b.id, Math.min(120, b.durationMin + 5))}
                                  className="w-4 h-4 rounded-full bg-[var(--color-white)] border border-[var(--color-ink-soft)]/40 flex items-center justify-center hover:bg-[var(--color-surface)] cursor-pointer"
                                  title="+5m"
                                  aria-label="Extend 5 minutes"
                                >
                                  <Plus className="w-2.5 h-2.5" />
                                </button>
                                {b.hourSlot > rows[0]?.hourSlot && (
                                  <button
                                    type="button"
                                    onClick={() => onMoveBlock(b.id, b.hourSlot - 1, 0)}
                                    className="w-4 h-4 rounded-full bg-[var(--color-white)] border border-[var(--color-ink-soft)]/40 flex items-center justify-center hover:bg-[var(--color-surface)] cursor-pointer"
                                    title="Move to previous hour"
                                    aria-label="Move to previous hour"
                                  >
                                    <ArrowUp className="w-2.5 h-2.5" />
                                  </button>
                                )}
                                {b.hourSlot < rows[rows.length - 1]?.hourSlot && (
                                  <button
                                    type="button"
                                    onClick={() => onMoveBlock(b.id, b.hourSlot + 1, 0)}
                                    className="w-4 h-4 rounded-full bg-[var(--color-white)] border border-[var(--color-ink-soft)]/40 flex items-center justify-center hover:bg-[var(--color-surface)] cursor-pointer"
                                    title="Move to next hour"
                                    aria-label="Move to next hour"
                                  >
                                    <ArrowDown className="w-2.5 h-2.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Wider Inline-End Drag Handle (Extend across :60 into Next Hour up to 120m) */}
                          {canCustomize && sl.spillsIntoNextMin === 0 && (
                            <button
                              type="button"
                              onPointerDown={(e) => startEndResizeDrag(e, b, row.hourSlot)}
                              title={reg.dragHint}
                              aria-label={`Resize ${b.patientName} duration`}
                              className="absolute inset-y-0 end-0 w-3.5 rounded-e-[var(--radius-md)] flex items-center justify-center opacity-35 group-hover:opacity-100 hover:bg-[var(--color-ink)]/15 cursor-ew-resize transition-opacity z-20"
                            >
                              <GripVertical className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 60fps Cursor-Locked Floating Card Overlay during 2D Drag */}
      {dragSession && dragSession.mode === 'move_2d' && (
        <div
          style={{
            left: dragSession.pointerX - dragSession.grabOffsetX,
            top: dragSession.pointerY - dragSession.grabOffsetY,
            width: dragSession.cardWidthPx,
            height: dragSession.cardHeightPx,
          }}
          className="fixed z-50 pointer-events-none rounded-[var(--radius-md)] px-3 py-1.5 bg-[var(--color-ink)] text-[var(--color-white)] shadow-[var(--shadow-overlay)] flex flex-col justify-between ring-2 ring-[var(--color-accent)] opacity-95"
        >
          <div className="flex items-center justify-between text-[10px] font-mono font-bold">
            <span>{dragSession.block.queueCode}</span>
            <span className="px-1.5 py-0.2 rounded-[var(--radius-pill)] bg-[var(--color-accent)] text-[var(--color-ink)]">
              {formatAbsTime(dragSession.snappedAbsStart, locale)} · {dragSession.snappedDurationMin}m
            </span>
          </div>
          <div className="text-xs font-bold truncate">
            <bdi dir="auto">{dragSession.block.patientName}</bdi>
          </div>
        </div>
      )}

      <p className="text-[11px] text-[var(--color-ink-muted)] px-1">{reg.dragHint}</p>
    </div>
  );
}

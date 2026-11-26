import type {
  CashLedgerSummary,
  ClinicDayBlock,
  DoorQueueSnapshot,
  FreeHourSegment,
  HourTimelineRow,
  PatientCycleState,
  ResolvedCycleStep,
  TimelineBlockSlice,
  VisitCycleTrack,
} from './types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function getAbsStart(b: Pick<ClinicDayBlock, 'hourSlot' | 'startMin'>): number {
  return b.hourSlot * 60 + b.startMin;
}

export function getAbsEnd(b: Pick<ClinicDayBlock, 'hourSlot' | 'startMin' | 'durationMin'>): number {
  return getAbsStart(b) + b.durationMin;
}

function withAbsRange(
  b: ClinicDayBlock,
  absStart: number,
  durationMin: number = b.durationMin
): ClinicDayBlock {
  const snappedStart = Math.max(0, Math.round(absStart / 5) * 5);
  const snappedDur = Math.max(5, Math.min(120, Math.round(durationMin / 5) * 5));
  return {
    ...b,
    hourSlot: Math.floor(snappedStart / 60),
    startMin: snappedStart % 60,
    durationMin: snappedDur,
  };
}

function isAnchoredBlock(b: ClinicDayBlock): boolean {
  return b.kind === 'break' || b.queueStatus === 'completed';
}

/**
 * Resolves the exact next step in a doctor's custom visit cycle for a patient.
 * Example: Pregnancy track (1 Consultation -> 2 Free Follow-ups -> resets to Consultation).
 * Enforces optional maxDaysWindow (e.g., 14-day free consultation expiry).
 */
export function resolveNextCycleStep(
  track: VisitCycleTrack,
  state?: PatientCycleState | null,
  nowIso: string = new Date().toISOString()
): ResolvedCycleStep {
  const steps = track.steps;
  if (!steps || steps.length === 0) {
    throw new Error(`Visit cycle track "${track.id}" has no steps defined.`);
  }

  if (!state || state.completedStepsInCycle <= 0 || state.completedStepsInCycle >= steps.length) {
    const firstStep = steps[0];
    return {
      trackId: track.id,
      trackNameEn: track.nameEn,
      trackNameAr: track.nameAr,
      step: firstStep,
      cycleNumber: state ? state.cycleNumber : 1,
      totalStepsInTrack: steps.length,
      isFreeFollowup: firstStep.feeEgp === 0,
      expiredWindowReset: false,
    };
  }

  const candidate = steps[state.completedStepsInCycle];
  if (candidate.maxDaysWindow != null && state.lastStepCompletedAt) {
    const lastTime = new Date(state.lastStepCompletedAt).getTime();
    const nowTime = new Date(nowIso).getTime();
    const daysElapsed = (nowTime - lastTime) / MS_PER_DAY;
    if (daysElapsed > candidate.maxDaysWindow) {
      const resetStep = steps[0];
      return {
        trackId: track.id,
        trackNameEn: track.nameEn,
        trackNameAr: track.nameAr,
        step: resetStep,
        cycleNumber: state.cycleNumber + 1,
        totalStepsInTrack: steps.length,
        isFreeFollowup: resetStep.feeEgp === 0,
        expiredWindowReset: true,
      };
    }
  }

  return {
    trackId: track.id,
    trackNameEn: track.nameEn,
    trackNameAr: track.nameAr,
    step: candidate,
    cycleNumber: state.cycleNumber,
    totalStepsInTrack: steps.length,
    isFreeFollowup: candidate.feeEgp === 0,
    expiredWindowReset: false,
  };
}

/**
 * Advances patient cycle counter when a visit step completes.
 * Wraps back to 0 and increments cycleNumber once all steps in the track finish.
 */
export function advanceCycleStateOnCompletion(
  track: VisitCycleTrack,
  currentState: PatientCycleState | null | undefined,
  completedStepIndex: number,
  patientId: string,
  orgId: string,
  nowIso: string = new Date().toISOString()
): PatientCycleState {
  const total = Math.max(1, track.steps.length);
  const nextCompletedCount = completedStepIndex + 1;
  const wrapped = nextCompletedCount >= total;

  return {
    id: currentState?.id || `pcs-${patientId}-${track.id}`,
    orgId,
    patientId,
    trackId: track.id,
    completedStepsInCycle: wrapped ? 0 : nextCompletedCount,
    lastStepCompletedAt: nowIso,
    cycleNumber: wrapped ? (currentState?.cycleNumber || 1) + 1 : (currentState?.cycleNumber || 1),
    updatedAt: nowIso,
  };
}

/**
 * Builds the 2D grid: Vertical rows (one per hour from startHour..maxHour),
 * slicing continuous cross-hour blocks accurately across `:60` -> `:00` boundaries.
 */
export function buildVerticalDayGrid(
  blocks: ClinicDayBlock[],
  startHour: number,
  endHour: number
): HourTimelineRow[] {
  const activeBlocks = blocks.filter((b) => b.queueStatus !== 'cancelled');
  const maxBlockHour = activeBlocks.reduce((maxH, b) => {
    const endH = Math.floor((getAbsEnd(b) - 1) / 60);
    return Math.max(maxH, endH);
  }, endHour);
  const effectiveEndHour = Math.max(endHour, maxBlockHour);

  const rows: HourTimelineRow[] = [];

  for (let hour = startHour; hour <= effectiveEndHour; hour++) {
    const hStart = hour * 60;
    const hEnd = (hour + 1) * 60;

    const intersecting = activeBlocks
      .filter((b) => getAbsStart(b) < hEnd && getAbsEnd(b) > hStart)
      .sort((a, b) => getAbsStart(a) - getAbsStart(b));

    const slices: TimelineBlockSlice[] = [];
    let borrowedByPrevMin = 0;
    let spilledToNextMin = 0;

    for (const blk of intersecting) {
      const absS = getAbsStart(blk);
      const absE = getAbsEnd(blk);
      const sliceStartMin = Math.max(0, absS - hStart);
      const sliceEndMin = Math.min(60, absE - hStart);
      const sliceDurationMin = Math.max(0, sliceEndMin - sliceStartMin);
      if (sliceDurationMin <= 0) continue;

      const isContinuationFromPrev = absS < hStart;
      const spillsIntoNextMin = absS >= hStart && absE > hEnd ? absE - hEnd : 0;

      if (isContinuationFromPrev) {
        borrowedByPrevMin += sliceDurationMin;
      }
      if (spillsIntoNextMin > 0) {
        spilledToNextMin += spillsIntoNextMin;
      }

      slices.push({
        block: blk,
        sliceStartMin,
        sliceEndMin,
        sliceDurationMin,
        isContinuationFromPrev,
        spillsIntoNextMin,
      });
    }

    // Compute uncovered free segments in [0..60]
    const freeSegments: FreeHourSegment[] = [];
    let gapCursor = 0;
    for (const sl of slices) {
      if (sl.sliceStartMin > gapCursor) {
        const dur = sl.sliceStartMin - gapCursor;
        if (dur >= 5) {
          freeSegments.push({
            hourSlot: hour,
            startMin: gapCursor,
            endMin: sl.sliceStartMin,
            durationMin: dur,
          });
        }
      }
      gapCursor = Math.max(gapCursor, sl.sliceEndMin);
    }
    if (gapCursor < 60) {
      const tailDur = 60 - gapCursor;
      if (tailDur >= 5) {
        freeSegments.push({
          hourSlot: hour,
          startMin: gapCursor,
          endMin: 60,
          durationMin: tailDur,
        });
      }
    }

    const totalBookedMin = slices.reduce((acc, s) => acc + s.sliceDurationMin, 0);
    const breakMin = slices
      .filter((s) => s.block.kind === 'break')
      .reduce((acc, s) => acc + s.sliceDurationMin, 0);

    rows.push({
      hourSlot: hour,
      blocks: intersecting.filter((b) => b.hourSlot === hour),
      slices,
      freeSegments,
      totalBookedMin,
      totalFreeMin: Math.max(0, 60 - totalBookedMin),
      breakMin,
      borrowedByPrevMin,
      spilledToNextMin,
      pullableFromPrevMin: 0,
    });
  }

  // Second pass: compute how many trailing minutes from `hour - 1` can be borrowed backward
  for (let i = 1; i < rows.length; i++) {
    const prevRow = rows[i - 1];
    const curRow = rows[i];
    const trailingFree = prevRow.freeSegments.find((f) => f.endMin === 60);
    const hasMovableOrigin = curRow.slices.some(
      (s) => !s.isContinuationFromPrev && !isAnchoredBlock(s.block)
    );
    if (trailingFree && hasMovableOrigin) {
      curRow.pullableFromPrevMin = trailingFree.durationMin;
    }
  }

  return rows;
}

/**
 * Continuous Stream Magnetic Solver:
 * Treats the day as one continuous minute stream (`absStart..absEnd`) around anchored blocks,
 * allowing consultations to borrow minutes seamlessly across `:60` -> `:00` hour boundaries
 * and rippling downstream blocks forward cleanly.
 */
export function repackContinuousStream(
  allBlocks: ClinicDayBlock[],
  fromAbsMin: number,
  startHour: number,
  endHour: number
): ClinicDayBlock[] {
  const shiftStartAbs = startHour * 60;
  const shiftHardCeilingAbs = (endHour + 4) * 60;
  const shiftNominalEndAbs = (endHour + 1) * 60;

  const cancelled = allBlocks.filter((b) => b.queueStatus === 'cancelled');
  const active = allBlocks.filter((b) => b.queueStatus !== 'cancelled');

  // Anchored/fixed barriers: breaks, completed visits, and untouched earlier blocks ending at or before fromAbsMin
  const barriers = active
    .filter((b) => isAnchoredBlock(b) || getAbsEnd(b) <= fromAbsMin)
    .map((b) => ({ ...b }))
    .sort((a, b) => getAbsStart(a) - getAbsStart(b));

  const movables = active
    .filter((b) => !isAnchoredBlock(b) && getAbsEnd(b) > fromAbsMin)
    .map((b) => ({ ...b }))
    .sort((a, b) => getAbsStart(a) - getAbsStart(b));

  // Build continuous free windows around barriers across [shiftStartAbs .. shiftHardCeilingAbs]
  const freeWindows: Array<{ start: number; end: number }> = [];
  let winCursor = shiftStartAbs;
  for (const bar of barriers) {
    const bStart = Math.max(shiftStartAbs, getAbsStart(bar));
    const bEnd = Math.min(shiftHardCeilingAbs, getAbsEnd(bar));
    if (bStart > winCursor) {
      freeWindows.push({ start: winCursor, end: bStart });
    }
    winCursor = Math.max(winCursor, bEnd);
  }
  if (winCursor < shiftHardCeilingAbs) {
    freeWindows.push({ start: winCursor, end: shiftHardCeilingAbs });
  }

  const placedMovables: ClinicDayBlock[] = [];
  let winIdx = 0;
  let cursor = freeWindows[0]?.start ?? shiftHardCeilingAbs;

  for (const item of movables) {
    const dur = Math.max(5, Math.min(120, item.durationMin));
    const itemStart = Math.max(shiftStartAbs, getAbsStart(item));

    while (winIdx < freeWindows.length) {
      const win = freeWindows[winIdx];
      // Do not pull an appointment backward across earlier barriers into a completely earlier window
      if (win.end <= itemStart) {
        winIdx++;
        continue;
      }
      cursor = Math.max(cursor, win.start);
      const desiredStart = Math.max(cursor, itemStart);

      if (desiredStart + dur <= win.end) {
        placedMovables.push(withAbsRange(item, desiredStart, dur));
        cursor = desiredStart + dur;
        break;
      }

      if (cursor + dur <= win.end) {
        // Pull tightly against earlier cursor before an anchored break
        placedMovables.push(withAbsRange(item, cursor, dur));
        cursor = cursor + dur;
        break;
      }

      winIdx++;
      cursor = freeWindows[winIdx]?.start ?? shiftHardCeilingAbs;
    }
  }

  // End-of-Shift Auto-Borrow Backward:
  // If overflow pushed past nominal clinic closing time, pull the movable tail earlier into available free slack
  const maxPlacedEnd = placedMovables.reduce((m, b) => Math.max(m, getAbsEnd(b)), 0);
  if (maxPlacedEnd > shiftNominalEndAbs && placedMovables.length > 0) {
    const excess = maxPlacedEnd - shiftNominalEndAbs;
    // Only pull inside the final contiguous free window so we never cross barriers
    const lastWin = freeWindows.find(
      (w) => getAbsStart(placedMovables[placedMovables.length - 1]) >= w.start &&
             getAbsStart(placedMovables[placedMovables.length - 1]) < w.end
    );
    if (lastWin) {
      const tailBlocks = placedMovables.filter(
        (b) => getAbsStart(b) >= lastWin.start && getAbsEnd(b) <= lastWin.end
      );
      const otherPlaced = placedMovables.filter(
        (b) => !(getAbsStart(b) >= lastWin.start && getAbsEnd(b) <= lastWin.end)
      );
      const totalTailDur = tailBlocks.reduce((sum, b) => sum + b.durationMin, 0);
      const maxAvailableShift = Math.max(
        0,
        getAbsStart(tailBlocks[0]) - lastWin.start +
          tailBlocks.reduce((gaps, b, idx) => {
            if (idx === 0) return 0;
            return gaps + Math.max(0, getAbsStart(b) - getAbsEnd(tailBlocks[idx - 1]));
          }, 0)
      );
      const pullTargetEnd = Math.max(lastWin.start + totalTailDur, maxPlacedEnd - Math.min(excess, maxAvailableShift));
      let revCursor = pullTargetEnd;
      const compactedTail: ClinicDayBlock[] = [];
      for (let i = tailBlocks.length - 1; i >= 0; i--) {
        const blk = tailBlocks[i];
        const newEnd = Math.min(getAbsEnd(blk), revCursor);
        const newStart = Math.max(lastWin.start, newEnd - blk.durationMin);
        compactedTail.unshift(withAbsRange(blk, newStart, blk.durationMin));
        revCursor = newStart;
      }
      return [...barriers, ...otherPlaced, ...compactedTail, ...cancelled];
    }
  }

  return [...barriers, ...placedMovables, ...cancelled];
}

/**
 * Backward-compatible wrapper delegating to the continuous minute stream solver.
 */
export function repackAndCascadeFromHour(
  allBlocks: ClinicDayBlock[],
  fromHour: number,
  startHour: number,
  endHour: number
): ClinicDayBlock[] {
  return repackContinuousStream(allBlocks, fromHour * 60, startHour, endHour);
}

/**
 * Resizes a timeline block horizontally (5-minute grid, 5..120 min),
 * seamlessly borrowing minutes from the next hour and rippling downstream blocks.
 */
export function resizeBlockWithAutoRipple(
  blocks: ClinicDayBlock[],
  blockId: string,
  newDurationMin: number,
  startHour: number,
  endHour: number
): ClinicDayBlock[] {
  const target = blocks.find((b) => b.id === blockId);
  if (!target) return blocks;

  const snapped = Math.max(5, Math.min(120, Math.round(newDurationMin / 5) * 5));
  // If explicitly resizing a break block, keep it anchored in place while rippling movables around its new end
  if (target.kind === 'break') {
    const updatedBreak = blocks.map((b) => (b.id === blockId ? { ...b, durationMin: snapped } : b));
    return repackContinuousStream(updatedBreak, getAbsStart(target), startHour, endHour);
  }
  const updated = blocks.map((b) => (b.id === blockId ? { ...b, durationMin: snapped } : b));
  return repackContinuousStream(updated, getAbsStart(target), startHour, endHour);
}

/**
 * Bidirectional Cross-Hour Start Adjustment & Magnetic Borrowing:
 * - Pulling start backward into `hour - 1` compresses any preceding movable slack up to the nearest
 *   anchored barrier (Prayer Break / Completed visit / In-Progress visit).
 * - `mode: 'stretch_start'` keeps end time fixed (making the appointment longer by borrowing earlier minutes).
 * - `mode: 'shift_wave'` keeps duration fixed and shifts the target + subsequent contiguous wave earlier/later.
 */
export function adjustBlockStartWithMagneticBorrow(
  blocks: ClinicDayBlock[],
  blockId: string,
  newAbsStartMin: number,
  mode: 'stretch_start' | 'shift_wave',
  startHour: number,
  endHour: number
): ClinicDayBlock[] {
  const target = blocks.find((b) => b.id === blockId);
  if (!target || (isAnchoredBlock(target) && target.kind !== 'break')) return blocks;

  const shiftStartAbs = startHour * 60;
  const origAbsStart = getAbsStart(target);
  const origAbsEnd = getAbsEnd(target);
  const desiredAbsStart = Math.max(shiftStartAbs, Math.round(newAbsStartMin / 5) * 5);

  const nonCancelledOthers = blocks.filter(
    (b) => b.queueStatus !== 'cancelled' && b.id !== blockId
  );
  const fixedBarriers = nonCancelledOthers.filter(
    (b) => isAnchoredBlock(b) || b.queueStatus === 'in_progress'
  );
  const otherMovables = nonCancelledOthers.filter(
    (b) => !isAnchoredBlock(b) && b.queueStatus !== 'in_progress'
  );

  // Determine nearest fixed barrier before origAbsStart
  const floorMin = fixedBarriers
    .filter((b) => getAbsEnd(b) <= origAbsStart)
    .reduce((maxEnd, b) => Math.max(maxEnd, getAbsEnd(b)), shiftStartAbs);

  let effectiveNewStart = Math.max(floorMin, desiredAbsStart);
  let workingBlocks = blocks.map((b) => ({ ...b }));

  if (effectiveNewStart < origAbsStart) {
    // Magnetically compress preceding movable blocks between [floorMin .. origAbsStart] if collided
    const precedingMovables = otherMovables
      .filter((m) => getAbsStart(m) >= floorMin && getAbsStart(m) < origAbsStart)
      .sort((a, b) => getAbsStart(a) - getAbsStart(b));

    let pushCursor = effectiveNewStart;
    const adjustedPreceding = new Map<string, ClinicDayBlock>();
    for (let i = precedingMovables.length - 1; i >= 0; i--) {
      const m = precedingMovables[i];
      const mEnd = getAbsEnd(m);
      if (mEnd > pushCursor) {
        const nextEnd = pushCursor;
        const nextStart = nextEnd - m.durationMin;
        adjustedPreceding.set(m.id, withAbsRange(m, nextStart, m.durationMin));
        pushCursor = nextStart;
      }
    }

    if (pushCursor < floorMin) {
      const deficit = floorMin - pushCursor;
      effectiveNewStart += deficit;
      for (const [id, m] of adjustedPreceding.entries()) {
        adjustedPreceding.set(id, withAbsRange(m, getAbsStart(m) + deficit, m.durationMin));
      }
    }

    workingBlocks = workingBlocks.map((b) => adjustedPreceding.get(b.id) || b);
  }

  const delta = effectiveNewStart - origAbsStart;
  if (mode === 'stretch_start') {
    const newDur = Math.max(5, Math.min(120, origAbsEnd - effectiveNewStart));
    workingBlocks = workingBlocks.map((b) =>
      b.id === blockId ? withAbsRange(b, effectiveNewStart, newDur) : b
    );
    return repackContinuousStream(
      workingBlocks,
      Math.min(effectiveNewStart, floorMin),
      startHour,
      endHour
    );
  }

  // mode === 'shift_wave'
  workingBlocks = workingBlocks.map((b) =>
    b.id === blockId ? withAbsRange(b, effectiveNewStart, b.durationMin) : b
  );

  if (delta < 0) {
    // Pull downstream movable wave earlier by delta while stopping before any fixed barrier
    const downstream = workingBlocks
      .filter(
        (b) =>
          b.queueStatus !== 'cancelled' &&
          b.id !== blockId &&
          !isAnchoredBlock(b) &&
          b.queueStatus !== 'in_progress' &&
          getAbsStart(b) >= origAbsEnd
      )
      .sort((a, b) => getAbsStart(a) - getAbsStart(b));

    const firstBlockingBarrierAfter = fixedBarriers
      .filter((bar) => getAbsStart(bar) >= origAbsEnd)
      .sort((a, b) => getAbsStart(a) - getAbsStart(b))[0];
    const barrierStart = firstBlockingBarrierAfter
      ? getAbsStart(firstBlockingBarrierAfter)
      : Infinity;

    let waveCursor = effectiveNewStart + target.durationMin;
    const wavePatch = new Map<string, ClinicDayBlock>();
    for (const d of downstream) {
      if (getAbsStart(d) >= barrierStart) break;
      const shiftedStart = Math.max(waveCursor, getAbsStart(d) + delta);
      wavePatch.set(d.id, withAbsRange(d, shiftedStart, d.durationMin));
      waveCursor = shiftedStart + d.durationMin;
    }
    workingBlocks = workingBlocks.map((b) => wavePatch.get(b.id) || b);
  }

  return repackContinuousStream(
    workingBlocks,
    Math.min(effectiveNewStart, origAbsStart),
    startHour,
    endHour
  );
}

/**
 * 1-Click Borrow from Previous Hour:
 * Pulls `targetHour`'s first movable appointment (and its wave) backward into the unused
 * trailing minutes of `targetHour - 1`.
 */
export function borrowMinutesFromPreviousHour(
  blocks: ClinicDayBlock[],
  targetHour: number,
  minutesToBorrow: number,
  startHour: number,
  endHour: number
): ClinicDayBlock[] {
  if (targetHour <= startHour || minutesToBorrow < 5) return blocks;
  const grid = buildVerticalDayGrid(blocks, startHour, endHour);
  const prevRow = grid.find((r) => r.hourSlot === targetHour - 1);
  const trailingFree = prevRow?.freeSegments.find((f) => f.endMin === 60);
  if (!trailingFree || trailingFree.durationMin < 5) return blocks;

  const firstMovable = blocks
    .filter(
      (b) =>
        b.queueStatus !== 'cancelled' &&
        !isAnchoredBlock(b) &&
        b.queueStatus !== 'in_progress' &&
        b.hourSlot === targetHour
    )
    .sort((a, b) => getAbsStart(a) - getAbsStart(b))[0];

  if (!firstMovable) return blocks;

  const actualBorrow = Math.min(
    Math.round(minutesToBorrow / 5) * 5,
    trailingFree.durationMin
  );
  const newAbsStart = targetHour * 60 - actualBorrow;
  return adjustBlockStartWithMagneticBorrow(
    blocks,
    firstMovable.id,
    newAbsStart,
    'shift_wave',
    startHour,
    endHour
  );
}

/**
 * 2D Magnetic Move Solver (Left / Right / Up / Down):
 * Places `blockId` smoothly at `targetAbsStartMin` (across any hour row), avoids anchored
 * barriers (completed visits & other breaks), swaps past movable neighbors based on midpoint,
 * compresses preceding movable slack backward when needed, and ripples following blocks forward.
 */
export function moveBlock2DWithMagneticRipple(
  blocks: ClinicDayBlock[],
  blockId: string,
  targetAbsStartMin: number,
  startHour: number,
  endHour: number
): ClinicDayBlock[] {
  const target = blocks.find((b) => b.id === blockId);
  if (!target) return blocks;
  if (target.queueStatus === 'completed' && target.kind !== 'break') return blocks;

  const shiftStartAbs = startHour * 60;
  const shiftHardCeilingAbs = (endHour + 4) * 60;
  const dur = Math.max(5, Math.min(120, target.durationMin));
  let desiredStart = Math.max(
    shiftStartAbs,
    Math.min((endHour + 1) * 60 - 5, Math.round(targetAbsStartMin / 5) * 5)
  );

  const cancelled = blocks.filter((b) => b.queueStatus === 'cancelled');
  const fixedBarriers = blocks
    .filter((b) => b.id !== blockId && b.queueStatus !== 'cancelled' && isAnchoredBlock(b))
    .map((b) => ({ ...b }))
    .sort((a, b) => getAbsStart(a) - getAbsStart(b));

  const otherMovables = blocks
    .filter((b) => b.id !== blockId && b.queueStatus !== 'cancelled' && !isAnchoredBlock(b))
    .map((b) => ({ ...b }))
    .sort((a, b) => getAbsStart(a) - getAbsStart(b));

  // 1. Snap around any overlapping fixed barrier cleanly (before or after whichever is closer)
  for (let pass = 0; pass <= fixedBarriers.length; pass++) {
    const hit = fixedBarriers.find(
      (bar) => desiredStart < getAbsEnd(bar) && desiredStart + dur > getAbsStart(bar)
    );
    if (!hit) break;
    const beforeCandidate = getAbsStart(hit) - dur;
    const afterCandidate = getAbsEnd(hit);
    const beforeValid =
      beforeCandidate >= shiftStartAbs &&
      !fixedBarriers.some(
        (b2) => beforeCandidate < getAbsEnd(b2) && beforeCandidate + dur > getAbsStart(b2)
      );
    if (
      beforeValid &&
      Math.abs(beforeCandidate - desiredStart) < Math.abs(afterCandidate - desiredStart)
    ) {
      desiredStart = beforeCandidate;
    } else {
      desiredStart = afterCandidate;
    }
  }

  // If moving a break, keep other movables flowing continuously around the break at its new position
  if (target.kind === 'break') {
    const movedBreak = withAbsRange(target, desiredStart, dur);
    return repackContinuousStream(
      [...fixedBarriers, movedBreak, ...otherMovables, ...cancelled],
      shiftStartAbs,
      startHour,
      endHour
    );
  }

  // 2. Partition movable neighbors by midpoint for smooth magnetic swapping
  const targetMid = desiredStart + dur / 2;
  const beforeGroup = otherMovables.filter((m) => getAbsStart(m) + m.durationMin / 2 < targetMid);
  const afterGroup = otherMovables.filter((m) => getAbsStart(m) + m.durationMin / 2 >= targetMid);

  // 3. Place `beforeGroup` in [shiftStartAbs .. desiredStart], packing backward only if colliding with desiredStart
  const placedBefore: ClinicDayBlock[] = [];
  let backCursor = desiredStart;
  const overflowFromBefore: ClinicDayBlock[] = [];

  for (let i = beforeGroup.length - 1; i >= 0; i--) {
    const m = beforeGroup[i];
    const mDur = Math.max(5, Math.min(120, m.durationMin));
    let mStart = Math.min(getAbsStart(m), backCursor - mDur);

    // Respect fixed barriers in [shiftStartAbs .. backCursor]
    for (const bar of [...fixedBarriers].reverse()) {
      if (mStart < getAbsEnd(bar) && mStart + mDur > getAbsStart(bar)) {
        mStart = getAbsStart(bar) - mDur;
      }
    }

    if (mStart < shiftStartAbs) {
      overflowFromBefore.unshift(m);
    } else {
      placedBefore.unshift(withAbsRange(m, mStart, mDur));
      backCursor = mStart;
    }
  }

  // If items from `beforeGroup` couldn't fit before `desiredStart` (e.g., hit shiftStartAbs),
  // keep them ahead of `desiredStart` by nudging `desiredStart` forward only if there's zero room
  if (overflowFromBefore.length > 0) {
    // Re-pack those overflowed items starting at shiftStartAbs (skipping barriers) and place target right after
    let fwd = shiftStartAbs;
    const repackedOverflow: ClinicDayBlock[] = [];
    for (const item of [...overflowFromBefore, ...placedBefore]) {
      const mDur = item.durationMin;
      for (const bar of fixedBarriers) {
        if (fwd < getAbsEnd(bar) && fwd + mDur > getAbsStart(bar)) {
          fwd = getAbsEnd(bar);
        }
      }
      repackedOverflow.push(withAbsRange(item, fwd, mDur));
      fwd += mDur;
    }
    placedBefore.length = 0;
    placedBefore.push(...repackedOverflow);
    desiredStart = Math.max(desiredStart, fwd);
    for (const bar of fixedBarriers) {
      if (desiredStart < getAbsEnd(bar) && desiredStart + dur > getAbsStart(bar)) {
        desiredStart = getAbsEnd(bar);
      }
    }
  }

  const placedTarget = withAbsRange(target, desiredStart, dur);

  // 4. Place `afterGroup` continuously starting >= desiredStart + dur, avoiding fixedBarriers
  const allBarriersWithTarget = [...fixedBarriers, placedTarget].sort(
    (a, b) => getAbsStart(a) - getAbsStart(b)
  );
  const freeWindowsAfter: Array<{ start: number; end: number }> = [];
  let winCur = desiredStart + dur;
  for (const bar of allBarriersWithTarget) {
    const bStart = getAbsStart(bar);
    const bEnd = getAbsEnd(bar);
    if (bEnd <= winCur) continue;
    if (bStart > winCur) {
      freeWindowsAfter.push({ start: winCur, end: bStart });
    }
    winCur = Math.max(winCur, bEnd);
  }
  if (winCur < shiftHardCeilingAbs) {
    freeWindowsAfter.push({ start: winCur, end: shiftHardCeilingAbs });
  }

  const placedAfter: ClinicDayBlock[] = [];
  let wIdx = 0;
  let cur = freeWindowsAfter[0]?.start ?? shiftHardCeilingAbs;

  for (const item of afterGroup) {
    const mDur = Math.max(5, Math.min(120, item.durationMin));
    const itemStart = Math.max(desiredStart + dur, getAbsStart(item));
    while (wIdx < freeWindowsAfter.length) {
      const win = freeWindowsAfter[wIdx];
      if (win.end <= itemStart) {
        wIdx++;
        continue;
      }
      cur = Math.max(cur, win.start);
      const cand = Math.max(cur, itemStart);
      if (cand + mDur <= win.end) {
        placedAfter.push(withAbsRange(item, cand, mDur));
        cur = cand + mDur;
        break;
      }
      if (cur + mDur <= win.end) {
        placedAfter.push(withAbsRange(item, cur, mDur));
        cur = cur + mDur;
        break;
      }
      wIdx++;
      cur = freeWindowsAfter[wIdx]?.start ?? shiftHardCeilingAbs;
    }
  }

  return [...fixedBarriers, ...placedBefore, placedTarget, ...placedAfter, ...cancelled];
}

/**
 * Moves a block vertically to another hour or horizontally within an hour,
 * delegating to the 2D magnetic ripple solver.
 */
export function moveBlockToHourSlot(
  blocks: ClinicDayBlock[],
  blockId: string,
  targetHour: number,
  targetStartMin: number,
  startHour: number,
  endHour: number
): ClinicDayBlock[] {
  const clampedHour = Math.max(startHour, Math.min(endHour, targetHour));
  const snappedMin = Math.max(0, Math.min(55, Math.round(targetStartMin / 5) * 5));
  return moveBlock2DWithMagneticRipple(
    blocks,
    blockId,
    clampedHour * 60 + snappedMin,
    startHour,
    endHour
  );
}

/**
 * System-First Door Queue (Anti-chaos Wave-Lock):
 * - Arrived patients in earlier/current waves ALWAYS enter before early arrivals from later waves.
 * - Urgent cases slot into their assigned wave without jumping ahead of an in-progress consultation.
 */
export function computeSystemDoorQueue(
  blocks: ClinicDayBlock[],
  currentHour: number
): DoorQueueSnapshot {
  const active = blocks.filter(
    (b) => b.kind !== 'break' && b.queueStatus !== 'cancelled' && b.queueStatus !== 'completed'
  );

  const activeBlock = active.find((b) => b.queueStatus === 'in_progress') || null;

  const waitingQueue = active
    .filter(
      (b) =>
        b.queueStatus === 'arrived' ||
        (b.queueStatus === 'early_arrival' && b.hourSlot <= currentHour)
    )
    .sort((a, b) => {
      if (a.hourSlot !== b.hourSlot) return a.hourSlot - b.hourSlot;
      if (a.kind === 'urgent' && b.kind !== 'urgent') return -1;
      if (a.kind !== 'urgent' && b.kind === 'urgent') return 1;
      return a.startMin - b.startMin;
    });

  const earlyHeldQueue = active
    .filter((b) => b.queueStatus === 'early_arrival' && b.hourSlot > currentHour)
    .sort((a, b) => {
      if (a.hourSlot !== b.hourSlot) return a.hourSlot - b.hourSlot;
      return a.startMin - b.startMin;
    });

  return {
    activeBlock,
    waitingQueue,
    earlyHeldQueue,
  };
}

/**
 * Computes real-time Cash & Free Follow-up reconciliation totals from timeline blocks.
 */
export function computeCashLedger(blocks: ClinicDayBlock[]): CashLedgerSummary {
  let paidCashTotal = 0;
  let paidWalletTotal = 0;
  let unpaidTotal = 0;
  let freeFollowupsCount = 0;
  let completedCount = 0;
  let urgentCount = 0;
  let medRepCount = 0;

  for (const b of blocks) {
    if (b.queueStatus === 'cancelled' || b.kind === 'break') continue;
    if (b.queueStatus === 'completed') completedCount++;
    if (b.kind === 'urgent') urgentCount++;
    if (b.kind === 'medical_rep') medRepCount++;

    if (b.paymentStatus === 'free_followup' || b.feeEgp === 0) {
      if (b.kind === 'cycle_step') freeFollowupsCount++;
    } else if (b.paymentStatus === 'paid_cash') {
      paidCashTotal += b.feeEgp;
    } else if (b.paymentStatus === 'paid_wallet') {
      paidWalletTotal += b.feeEgp;
    } else if (b.paymentStatus === 'unpaid') {
      unpaidTotal += b.feeEgp;
    }
  }

  return {
    paidCashTotal,
    paidWalletTotal,
    unpaidTotal,
    freeFollowupsCount,
    completedCount,
    urgentCount,
    medRepCount,
  };
}

/**
 * Parses and executes quick natural-language timeline customization commands (AR & EN).
 * Examples:
 * - "بريك صلاة 15 دقيقة الساعة 7" / "break 15m at 19"
 * - "أخر المواعيد 15 دقيقة من الساعة 6" / "shift 15m from 18"
 * - "ضغط الفجوات" / "compact"
 */
export function parseAndApplyTimelineCommand(
  commandText: string,
  blocks: ClinicDayBlock[],
  clinicId: string,
  dateKey: string,
  startHour: number,
  endHour: number,
  currentHour: number
): { blocks: ClinicDayBlock[]; summaryEn: string; summaryAr: string } {
  const text = commandText.trim();
  const lower = text.toLowerCase();

  const nums = (text.match(/\d+/g) || []).map((n) => parseInt(n, 10));

  const normalizeClinicHour = (rawHour: number | undefined): number => {
    if (rawHour == null || isNaN(rawHour)) return currentHour;
    if (rawHour >= 1 && rawHour <= 11 && startHour >= 12) {
      return rawHour + 12;
    }
    return Math.max(startHour, Math.min(endHour, rawHour));
  };

  // 1. Compact / close gaps across the continuous stream
  if (
    lower.includes('compact') ||
    lower.includes('close gap') ||
    text.includes('ضغط') ||
    text.includes('سد الفجوات') ||
    text.includes('سد الفراغات')
  ) {
    const compacted = blocks.map((b) =>
      isAnchoredBlock(b) ? b : withAbsRange(b, startHour * 60, b.durationMin)
    );
    const repacked = repackContinuousStream(compacted, startHour * 60, startHour, endHour);
    return {
      blocks: repacked,
      summaryEn: 'Compacted all movable slots across hours to eliminate empty gaps.',
      summaryAr: 'تم ضغط المواعيد وسد الفراغات الفاضية عبر الساعات.',
    };
  }

  // 2. Insert Prayer / Rest Break
  if (
    lower.includes('break') ||
    lower.includes('prayer') ||
    text.includes('بريك') ||
    text.includes('استراحة') ||
    text.includes('صلاة') ||
    text.includes('راحة')
  ) {
    const dur = nums[0] && nums[0] >= 5 && nums[0] <= 45 ? Math.round(nums[0] / 5) * 5 : 15;
    const hour = nums.length >= 2 ? normalizeClinicHour(nums[1]) : currentHour;

    const completedEnd = blocks
      .filter((b) => b.hourSlot === hour && b.queueStatus === 'completed')
      .reduce((max, b) => Math.max(max, b.startMin + b.durationMin), 0);

    const newBreak: ClinicDayBlock = {
      id: `blk-brk-${Date.now()}`,
      orgId: 'org-nile',
      clinicId,
      dateKey,
      hourSlot: hour,
      startMin: Math.min(45, completedEnd),
      durationMin: dur,
      kind: 'break',
      patientId: null,
      patientName: text.includes('صلاة') || lower.includes('prayer') ? 'Prayer Break' : 'Clinic Break',
      queueCode: 'BRK',
      stepIndex: 0,
      stepLabelEn: `Break (${dur}m)`,
      stepLabelAr: `استراحة (${dur} د)`,
      queueStatus: 'completed',
      feeEgp: 0,
      paymentStatus: 'free_followup',
      createdAt: new Date().toISOString(),
    };

    const nextBlocks = repackContinuousStream([...blocks, newBreak], hour * 60, startHour, endHour);
    return {
      blocks: nextBlocks,
      summaryEn: `Added ${dur}m break at ${hour > 12 ? hour - 12 : hour}:00 and rippled downstream slots.`,
      summaryAr: `تمت إضافة استراحة ${dur} دقيقة وإزاحة المواعيد التالية تلقائياً.`,
    };
  }

  // 3. Urgent / Emergency quick buffer
  if (lower.includes('urgent') || lower.includes('emergency') || text.includes('طوارئ') || text.includes('مستعجل')) {
    const dur = nums[0] && nums[0] >= 5 && nums[0] <= 30 ? Math.round(nums[0] / 5) * 5 : 15;
    const grid = buildVerticalDayGrid(blocks, currentHour, endHour);
    const targetRow = grid.find((r) => r.totalFreeMin >= dur) || grid[0];
    const targetStart = targetRow?.freeSegments[0]?.startMin ?? 0;
    const targetHour = targetRow?.hourSlot ?? currentHour;

    const urgentBlk: ClinicDayBlock = {
      id: `blk-urg-${Date.now()}`,
      orgId: 'org-nile',
      clinicId,
      dateKey,
      hourSlot: targetHour,
      startMin: targetStart,
      durationMin: dur,
      kind: 'urgent',
      patientId: null,
      patientName: 'Urgent Walk-in Case',
      queueCode: `U-${Math.floor(10 + Math.random() * 89)}`,
      stepIndex: 0,
      stepLabelEn: 'Urgent Case',
      stepLabelAr: 'كشف مستعجل / طوارئ',
      queueStatus: 'arrived',
      feeEgp: 650,
      paymentStatus: 'paid_cash',
      createdAt: new Date().toISOString(),
    };

    const nextBlocks = repackContinuousStream(
      [...blocks, urgentBlk],
      targetHour * 60 + targetStart,
      startHour,
      endHour
    );
    return {
      blocks: nextBlocks,
      summaryEn: `Inserted ${dur}m urgent slot at ${targetHour > 12 ? targetHour - 12 : targetHour}:00.`,
      summaryAr: `تم إدراج حالة مستعجلة (${dur} دقيقة) وتنظيم الطابور تلقائياً.`,
    };
  }

  // 4. Default: Shift / Delay appointments by N minutes from hour H
  const delayMin = nums[0] && nums[0] >= 5 && nums[0] <= 60 ? Math.round(nums[0] / 5) * 5 : 15;
  const fromHour = nums.length >= 2 ? normalizeClinicHour(nums[1]) : currentHour;

  const shifted = blocks.map((b) => {
    if (b.hourSlot >= fromHour && !isAnchoredBlock(b) && b.queueStatus !== 'in_progress') {
      return withAbsRange(b, getAbsStart(b) + delayMin, b.durationMin);
    }
    return b;
  });

  const rippled = repackContinuousStream(shifted, fromHour * 60, startHour, endHour);
  return {
    blocks: rippled,
    summaryEn: `Shifted upcoming appointments by +${delayMin}m from ${fromHour > 12 ? fromHour - 12 : fromHour}:00.`,
    summaryAr: `تم تأخير المواعيد القادمة بمقدار ${delayMin} دقيقة وإعادة ترتيب الموجات.`,
  };
}

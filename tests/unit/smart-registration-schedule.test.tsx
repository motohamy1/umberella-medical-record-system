import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readStore, writeStore } from '@/data/db';
import { getPatients } from '@/data/repository';
import {
  adjustBlockStartWithMagneticBorrow,
  advanceCycleStateOnCompletion,
  borrowMinutesFromPreviousHour,
  buildVerticalDayGrid,
  computeCashLedger,
  computeSystemDoorQueue,
  moveBlock2DWithMagneticRipple,
  moveBlockToHourSlot,
  parseAndApplyTimelineCommand,
  resizeBlockWithAutoRipple,
  resolveNextCycleStep,
} from '@/modules/registration/scheduleEngine';
import { handleReceptionistBotTurn } from '@/modules/registration/repository';
import type {
  ClinicDayBlock,
  PatientCycleState,
  VisitCycleTrack,
} from '@/modules/registration/types';

let originalStoreSnapshot: string | null = null;

beforeAll(() => {
  const store = readStore();
  originalStoreSnapshot = JSON.stringify(store);
});

afterAll(() => {
  if (originalStoreSnapshot) {
    writeStore(JSON.parse(originalStoreSnapshot));
  }
});

describe('Service 1: Smart Registration, Visit Cycles & 2D Clinic Day Timeline', () => {
  const pregnancyTrack: VisitCycleTrack = {
    id: 'track-preg',
    orgId: 'org-nile',
    clinicId: 'clinic-obgyn',
    nameEn: 'Pregnancy Follow-up',
    nameAr: 'مسار متابعة الحمل',
    isDefault: true,
    steps: [
      { index: 0, labelEn: 'Consultation + Sonar', labelAr: 'كشف + سونار', durationMin: 15, feeEgp: 500, maxDaysWindow: null },
      { index: 1, labelEn: 'Follow-up 1 of 2', labelAr: 'إعادة 1 من 2', durationMin: 10, feeEgp: 0, maxDaysWindow: 30 },
      { index: 2, labelEn: 'Follow-up 2 of 2', labelAr: 'إعادة 2 من 2', durationMin: 10, feeEgp: 0, maxDaysWindow: 30 },
    ],
  };

  it('resolves custom doctor visit cycles (1 Consult -> 2 Free Follow-ups -> resets to New Cycle)', () => {
    const now = '2026-11-26T12:00:00Z';

    // Step 0: New patient starts with Consultation (500 EGP)
    const step0 = resolveNextCycleStep(pregnancyTrack, null, now);
    expect(step0.step.index).toBe(0);
    expect(step0.step.feeEgp).toBe(500);
    expect(step0.isFreeFollowup).toBe(false);

    // Complete Step 0 -> State advances to step 1
    const state1 = advanceCycleStateOnCompletion(pregnancyTrack, null, 0, 'p-test', 'org-nile', now);
    expect(state1.completedStepsInCycle).toBe(1);
    const step1 = resolveNextCycleStep(pregnancyTrack, state1, now);
    expect(step1.step.index).toBe(1);
    expect(step1.step.labelAr).toBe('إعادة 1 من 2');
    expect(step1.isFreeFollowup).toBe(true);

    // Complete Step 1 -> State advances to step 2
    const state2 = advanceCycleStateOnCompletion(pregnancyTrack, state1, 1, 'p-test', 'org-nile', now);
    expect(state2.completedStepsInCycle).toBe(2);
    const step2 = resolveNextCycleStep(pregnancyTrack, state2, now);
    expect(step2.step.index).toBe(2);
    expect(step2.step.labelAr).toBe('إعادة 2 من 2');
    expect(step2.isFreeFollowup).toBe(true);

    // Complete Step 2 -> Wraps back to Step 0, cycleNumber 2
    const state3 = advanceCycleStateOnCompletion(pregnancyTrack, state2, 2, 'p-test', 'org-nile', now);
    expect(state3.completedStepsInCycle).toBe(0);
    expect(state3.cycleNumber).toBe(2);
    const nextCycleStart = resolveNextCycleStep(pregnancyTrack, state3, now);
    expect(nextCycleStart.step.index).toBe(0);
    expect(nextCycleStart.step.feeEgp).toBe(500);
  });

  it('resets follow-up eligibility to new paid consultation when maxDaysWindow expires', () => {
    const expiredState: PatientCycleState = {
      id: 'pcs-exp',
      orgId: 'org-nile',
      patientId: 'p-exp',
      trackId: 'track-preg',
      completedStepsInCycle: 1,
      lastStepCompletedAt: '2026-10-01T12:00:00Z', // 56 days before Nov 26 (> 30 day window)
      cycleNumber: 1,
      updatedAt: '2026-10-01T12:00:00Z',
    };

    const resolved = resolveNextCycleStep(pregnancyTrack, expiredState, '2026-11-26T12:00:00Z');
    expect(resolved.step.index).toBe(0);
    expect(resolved.expiredWindowReset).toBe(true);
    expect(resolved.step.feeEgp).toBe(500);
  });

  it('builds 2D Vertical-Day x Horizontal-Hour grid and computes clickable free segments', () => {
    const blocks: ClinicDayBlock[] = [
      {
        id: 'b1', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 18, startMin: 0, durationMin: 20, kind: 'cycle_step',
        patientId: 'p-1', patientName: 'Fatma', queueCode: 'B-01',
        stepIndex: 0, stepLabelEn: 'Consult', stepLabelAr: 'كشف',
        queueStatus: 'in_progress', feeEgp: 500, paymentStatus: 'paid_cash',
        createdAt: '2026-11-26T10:00:00Z',
      },
      {
        id: 'b2', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 18, startMin: 30, durationMin: 15, kind: 'cycle_step',
        patientId: 'p-2', patientName: 'Nour', queueCode: 'B-02',
        stepIndex: 1, stepLabelEn: 'Follow-up', stepLabelAr: 'إعادة',
        queueStatus: 'arrived', feeEgp: 0, paymentStatus: 'free_followup',
        createdAt: '2026-11-26T10:00:00Z',
      },
    ];

    const grid = buildVerticalDayGrid(blocks, 17, 19);
    expect(grid.length).toBe(3);

    const hour18 = grid.find((r) => r.hourSlot === 18)!;
    expect(hour18.totalBookedMin).toBe(35);
    expect(hour18.totalFreeMin).toBe(25);
    expect(hour18.freeSegments).toEqual([
      { hourSlot: 18, startMin: 20, endMin: 30, durationMin: 10 },
      { hourSlot: 18, startMin: 45, endMin: 60, durationMin: 15 },
    ]);
  });

  it('supports Forward Cross-Hour Borrowing (spilling past :60 into next hour) and anchored Prayer Break rippling', () => {
    const blocks: ClinicDayBlock[] = [
      {
        id: 'b-18-1', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 18, startMin: 0, durationMin: 30, kind: 'cycle_step',
        patientId: 'p-1', patientName: 'Patient 1', queueCode: 'B-01',
        stepIndex: 0, stepLabelEn: 'Consult', stepLabelAr: 'كشف',
        queueStatus: 'in_progress', feeEgp: 500, paymentStatus: 'paid_cash',
        createdAt: '2026-11-26T10:00:00Z',
      },
      {
        id: 'b-18-2', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 18, startMin: 45, durationMin: 15, kind: 'cycle_step',
        patientId: 'p-2', patientName: 'Patient 2', queueCode: 'B-02',
        stepIndex: 0, stepLabelEn: 'Consult', stepLabelAr: 'كشف',
        queueStatus: 'arrived', feeEgp: 500, paymentStatus: 'paid_cash',
        createdAt: '2026-11-26T10:00:00Z',
      },
      {
        id: 'b-19-1', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 19, startMin: 0, durationMin: 15, kind: 'cycle_step',
        patientId: 'p-3', patientName: 'Patient 3', queueCode: 'C-01',
        stepIndex: 0, stepLabelEn: 'Consult', stepLabelAr: 'كشف',
        queueStatus: 'booked', feeEgp: 500, paymentStatus: 'unpaid',
        createdAt: '2026-11-26T10:00:00Z',
      },
      {
        id: 'b-20-brk', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 20, startMin: 0, durationMin: 15, kind: 'break',
        patientId: null, patientName: 'Prayer Break', queueCode: 'BRK',
        stepIndex: 0, stepLabelEn: 'Prayer Break', stepLabelAr: 'استراحة صلاة',
        queueStatus: 'completed', feeEgp: 0, paymentStatus: 'free_followup',
        createdAt: '2026-11-26T10:00:00Z',
      },
    ];

    // Extend b-18-2 (at 18:45) from 15m -> 30m: runs 18:45 -> 19:15 (borrowing 15m from hour 19!)
    const rippled = resizeBlockWithAutoRipple(blocks, 'b-18-2', 30, 17, 20);
    const b2 = rippled.find((b) => b.id === 'b-18-2')!;
    const b3 = rippled.find((b) => b.id === 'b-19-1')!;
    const brk = rippled.find((b) => b.id === 'b-20-brk')!;

    expect(b2.hourSlot).toBe(18);
    expect(b2.startMin).toBe(45);
    expect(b2.durationMin).toBe(30);
    // Hour 19's Patient 3 automatically rippled to 19:15
    expect(b3.hourSlot).toBe(19);
    expect(b3.startMin).toBe(15);
    expect(brk.hourSlot).toBe(20);
    expect(brk.startMin).toBe(0);

    // Verify 2D Grid Slices represent the cross-hour spill accurately
    const grid = buildVerticalDayGrid(rippled, 17, 20);
    const row18 = grid.find((r) => r.hourSlot === 18)!;
    const row19 = grid.find((r) => r.hourSlot === 19)!;

    const originSlice = row18.slices.find((s) => s.block.id === 'b-18-2')!;
    expect(originSlice.sliceStartMin).toBe(45);
    expect(originSlice.sliceDurationMin).toBe(15);
    expect(originSlice.spillsIntoNextMin).toBe(15);

    const contSlice = row19.slices.find((s) => s.block.id === 'b-18-2')!;
    expect(contSlice.sliceStartMin).toBe(0);
    expect(contSlice.sliceDurationMin).toBe(15);
    expect(contSlice.isContinuationFromPrev).toBe(true);
    expect(row19.borrowedByPrevMin).toBe(15);

    // Verify manual vertical move works cleanly
    const moved = moveBlockToHourSlot(rippled, 'b-19-1', 20, 15, 17, 20);
    expect(moved.find((b) => b.id === 'b-19-1')?.hourSlot).toBe(20);
  });

  it('supports Backward Cross-Hour Borrowing (pulling wave or stretching start into unused tail of previous hour)', () => {
    const blocks: ClinicDayBlock[] = [
      {
        id: 'b-18-done', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 18, startMin: 0, durationMin: 40, kind: 'cycle_step',
        patientId: 'p-1', patientName: 'Done Patient', queueCode: 'B-01',
        stepIndex: 0, stepLabelEn: 'Consult', stepLabelAr: 'كشف',
        queueStatus: 'completed', feeEgp: 500, paymentStatus: 'paid_cash',
        createdAt: '2026-11-26T10:00:00Z',
      },
      {
        id: 'b-19-1', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 19, startMin: 0, durationMin: 20, kind: 'cycle_step',
        patientId: 'p-2', patientName: 'Wave 7PM First', queueCode: 'C-01',
        stepIndex: 0, stepLabelEn: 'Consult', stepLabelAr: 'كشف',
        queueStatus: 'arrived', feeEgp: 500, paymentStatus: 'paid_cash',
        createdAt: '2026-11-26T10:00:00Z',
      },
      {
        id: 'b-19-2', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 19, startMin: 20, durationMin: 20, kind: 'cycle_step',
        patientId: 'p-3', patientName: 'Wave 7PM Second', queueCode: 'C-02',
        stepIndex: 0, stepLabelEn: 'Consult', stepLabelAr: 'كشف',
        queueStatus: 'booked', feeEgp: 500, paymentStatus: 'unpaid',
        createdAt: '2026-11-26T10:00:00Z',
      },
    ];

    const initialGrid = buildVerticalDayGrid(blocks, 17, 20);
    const row19Before = initialGrid.find((r) => r.hourSlot === 19)!;
    expect(row19Before.pullableFromPrevMin).toBe(20); // 18:40..19:00 is free

    // 1. Pull Hour 19's wave 15m earlier into Hour 18's unused tail
    const borrowed = borrowMinutesFromPreviousHour(blocks, 19, 15, 17, 20);
    const firstAfter = borrowed.find((b) => b.id === 'b-19-1')!;
    const secondAfter = borrowed.find((b) => b.id === 'b-19-2')!;

    expect(firstAfter.hourSlot).toBe(18);
    expect(firstAfter.startMin).toBe(45); // 18:45 -> 19:05
    expect(firstAfter.durationMin).toBe(20);
    expect(secondAfter.hourSlot).toBe(19);
    expect(secondAfter.startMin).toBe(5); // 19:05 -> 19:25 (pulled 15m earlier too!)

    // 2. Stretch start of b-19-1 back to 18:40 (borrowing 5 more min as extra consultation duration)
    const stretched = adjustBlockStartWithMagneticBorrow(
      blocks,
      'b-19-1',
      18 * 60 + 40,
      'stretch_start',
      17,
      20
    );
    const stretchedFirst = stretched.find((b) => b.id === 'b-19-1')!;
    expect(stretchedFirst.hourSlot).toBe(18);
    expect(stretchedFirst.startMin).toBe(40);
    expect(stretchedFirst.durationMin).toBe(40); // 18:40 -> 19:20
  });

  it('supports smooth 2D magnetic drag (left/right swap + up/down across hours avoiding prayer breaks)', () => {
    const blocks: ClinicDayBlock[] = [
      {
        id: 'm1', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 18, startMin: 0, durationMin: 20, kind: 'cycle_step',
        patientId: 'p-1', patientName: 'First', queueCode: 'B-01',
        stepIndex: 0, stepLabelEn: 'Consult', stepLabelAr: 'كشف',
        queueStatus: 'arrived', feeEgp: 500, paymentStatus: 'paid_cash',
        createdAt: '2026-11-26T10:00:00Z',
      },
      {
        id: 'm2', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 18, startMin: 20, durationMin: 20, kind: 'cycle_step',
        patientId: 'p-2', patientName: 'Second', queueCode: 'B-02',
        stepIndex: 0, stepLabelEn: 'Consult', stepLabelAr: 'كشف',
        queueStatus: 'booked', feeEgp: 500, paymentStatus: 'unpaid',
        createdAt: '2026-11-26T10:00:00Z',
      },
      {
        id: 'brk', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 19, startMin: 0, durationMin: 15, kind: 'break',
        patientId: null, patientName: 'Prayer Break', queueCode: 'BRK',
        stepIndex: 0, stepLabelEn: 'Prayer Break', stepLabelAr: 'صلاة',
        queueStatus: 'completed', feeEgp: 0, paymentStatus: 'free_followup',
        createdAt: '2026-11-26T10:00:00Z',
      },
    ];

    // 1. Drag m2 left to 18:00 -> swaps smoothly ahead of m1, rippling m1 to 18:20
    const swapped = moveBlock2DWithMagneticRipple(blocks, 'm2', 18 * 60, 17, 20);
    expect(swapped.find((b) => b.id === 'm2')?.startMin).toBe(0);
    expect(swapped.find((b) => b.id === 'm1')?.startMin).toBe(20);

    // 2. Drag m2 down onto 19:05 (overlapping 19:00-19:15 Prayer Break) -> hops cleanly after break at 19:15
    const hoppedBreak = moveBlock2DWithMagneticRipple(swapped, 'm2', 19 * 60 + 5, 17, 20);
    const m2After = hoppedBreak.find((b) => b.id === 'm2')!;
    expect(m2After.hourSlot).toBe(19);
    expect(m2After.startMin).toBe(15);
  });

  it('enforces Wave-Locked Door Queue (early arrivals cannot jump ahead of current wave) and computes cash ledger', () => {
    const blocks: ClinicDayBlock[] = [
      {
        id: 'cur', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 18, startMin: 0, durationMin: 15, kind: 'cycle_step',
        patientId: 'p-1', patientName: 'In Room', queueCode: 'B-01',
        stepIndex: 0, stepLabelEn: 'Consult', stepLabelAr: 'كشف',
        queueStatus: 'in_progress', feeEgp: 500, paymentStatus: 'paid_cash',
        createdAt: '2026-11-26T10:00:00Z',
      },
      {
        id: 'early-19', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 19, startMin: 0, durationMin: 15, kind: 'cycle_step',
        patientId: 'p-early', patientName: 'Early 7PM Patient', queueCode: 'C-01',
        stepIndex: 0, stepLabelEn: 'Consult', stepLabelAr: 'كشف',
        queueStatus: 'early_arrival', feeEgp: 500, paymentStatus: 'paid_cash',
        createdAt: '2026-11-26T10:00:00Z',
      },
      {
        id: 'ready-18', orgId: 'org-nile', clinicId: 'c1', dateKey: '2026-11-26',
        hourSlot: 18, startMin: 15, durationMin: 10, kind: 'cycle_step',
        patientId: 'p-ready', patientName: 'On-Time 6PM Patient', queueCode: 'B-02',
        stepIndex: 1, stepLabelEn: 'Follow-up', stepLabelAr: 'إعادة',
        queueStatus: 'arrived', feeEgp: 0, paymentStatus: 'free_followup',
        createdAt: '2026-11-26T10:00:00Z',
      },
    ];

    const door = computeSystemDoorQueue(blocks, 18);
    expect(door.activeBlock?.id).toBe('cur');
    expect(door.waitingQueue.map((b) => b.id)).toEqual(['ready-18']);
    expect(door.earlyHeldQueue.map((b) => b.id)).toEqual(['early-19']);

    const ledger = computeCashLedger(blocks);
    expect(ledger.paidCashTotal).toBe(1000);
    expect(ledger.freeFollowupsCount).toBe(1);
  });

  it('applies Arabic/English quick AI timeline commands and handles AI Receptionist Bot booking', async () => {
    const cmdRes = parseAndApplyTimelineCommand(
      'بريك صلاة 15 دقيقة الساعة 7',
      [],
      'clinic-obgyn',
      '2026-11-26',
      17,
      21,
      18
    );
    expect(cmdRes.blocks.some((b) => b.kind === 'break' && b.hourSlot === 19 && b.durationMin === 15)).toBe(true);

    const patients = await getPatients();
    const targetPatient = patients[0];
    expect(targetPatient).toBeDefined();

    const botTurn = await handleReceptionistBotTurn({
      message: `عايزة أحجز متابعة حمل لـ ${targetPatient.name} الساعة 8`,
      clinicId: 'clinic-obgyn',
      locale: 'ar',
    });
    expect(botTurn.bookedBlock).toBeDefined();
    expect(botTurn.bookedBlock?.patientName).toBe(targetPatient.name);
    expect(botTurn.replyText).toContain(targetPatient.name);
  });
});

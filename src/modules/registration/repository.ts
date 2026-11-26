import { GoogleGenAI } from '@google/genai';
import { getDb, readStore, writeStore } from '@/data/db';
import { createVisit, getPatientById, getPatients } from '@/data/repository';
import type { Patient } from '@/data/types';
import {
  getDefaultClinics,
  getDefaultClinicDayBlocks,
  getDefaultPatientCycleStates,
  getDefaultVisitCycleTracks,
  getTodayDateKey,
} from './defaultClinicConfig';
import {
  adjustBlockStartWithMagneticBorrow,
  advanceCycleStateOnCompletion,
  borrowMinutesFromPreviousHour,
  buildVerticalDayGrid,
  computeCashLedger,
  computeSystemDoorQueue,
  moveBlockToHourSlot,
  parseAndApplyTimelineCommand,
  repackContinuousStream,
  resizeBlockWithAutoRipple,
  resolveNextCycleStep,
} from './scheduleEngine';
import type {
  ClinicConfig,
  ClinicDayBlock,
  DayBlockKind,
  PatientCycleState,
  PatientQueueTrackerSnapshot,
  PaymentStatus,
  QueueOverrideAudit,
  RegistrationHubSnapshot,
  ResolvedCycleStep,
  VisitCycleTrack,
} from './types';

interface RegistrationStoreShape {
  clinics: ClinicConfig[];
  visitCycleTracks: VisitCycleTrack[];
  patientCycleStates: PatientCycleState[];
  clinicDayBlocks: ClinicDayBlock[];
  queueOverrideAudits: QueueOverrideAudit[];
  [key: string]: unknown;
}

function ensureInitializedStore(): RegistrationStoreShape {
  const store = readStore() as RegistrationStoreShape;
  let dirty = false;

  if (!Array.isArray(store.clinics) || store.clinics.length === 0) {
    store.clinics = getDefaultClinics();
    dirty = true;
  }
  if (!Array.isArray(store.visitCycleTracks) || store.visitCycleTracks.length === 0) {
    store.visitCycleTracks = getDefaultVisitCycleTracks();
    dirty = true;
  }
  if (!Array.isArray(store.patientCycleStates) || store.patientCycleStates.length === 0) {
    store.patientCycleStates = getDefaultPatientCycleStates();
    dirty = true;
  }
  const today = getTodayDateKey();
  if (!Array.isArray(store.clinicDayBlocks) || store.clinicDayBlocks.length === 0) {
    store.clinicDayBlocks = getDefaultClinicDayBlocks(today);
    dirty = true;
  }
  if (!Array.isArray(store.queueOverrideAudits)) {
    store.queueOverrideAudits = [];
    dirty = true;
  }

  if (dirty) {
    writeStore(store);
  }
  return store;
}

export function getDefaultCurrentHour(clinic: ClinicConfig): number {
  const nowHour = new Date().getHours();
  if (nowHour >= clinic.startHour && nowHour <= clinic.endHour) {
    return nowHour;
  }
  // Demo/outside-shift default: 6:00 PM wave (18) so live consultation + wave lock are demonstrable anytime
  return Math.min(clinic.endHour, clinic.startHour + 1);
}

export async function getRegistrationHubSnapshot(
  clinicId?: string,
  dateKey?: string
): Promise<RegistrationHubSnapshot> {
  const store = ensureInitializedStore();
  const clinics: ClinicConfig[] = store.clinics;
  const activeClinic =
    clinics.find((c) => c.id === clinicId) || clinics[0] || getDefaultClinics()[0];
  const resolvedDate = dateKey || getTodayDateKey();

  let blocks: ClinicDayBlock[] = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => b.clinicId === activeClinic.id && b.dateKey === resolvedDate
  );

  // If date switched or clinic had blocks seeded on another day, keep blocks accessible for today
  if (blocks.length === 0 && !dateKey) {
    blocks = (store.clinicDayBlocks || []).filter(
      (b: ClinicDayBlock) => b.clinicId === activeClinic.id
    );
  }

  const tracks: VisitCycleTrack[] = (store.visitCycleTracks || []).filter(
    (t: VisitCycleTrack) => t.clinicId === activeClinic.id
  );
  const currentHour = getDefaultCurrentHour(activeClinic);
  const rows = buildVerticalDayGrid(blocks, activeClinic.startHour, activeClinic.endHour);
  const doorQueue = computeSystemDoorQueue(blocks, currentHour);
  const cashLedger = computeCashLedger(blocks);
  const overrides: QueueOverrideAudit[] = (store.queueOverrideAudits || []).filter(
    (o: QueueOverrideAudit) => o.clinicId === activeClinic.id
  );

  return {
    clinics,
    activeClinic,
    dateKey: resolvedDate,
    currentHour,
    tracks,
    rows,
    blocks,
    doorQueue,
    cashLedger,
    overrides,
    patientCycleStates: store.patientCycleStates || [],
  };
}

export async function previewPatientCycleStep(
  patientId: string,
  trackId: string
): Promise<ResolvedCycleStep | null> {
  const store = ensureInitializedStore();
  const track: VisitCycleTrack | undefined = (store.visitCycleTracks || []).find(
    (t: VisitCycleTrack) => t.id === trackId
  );
  if (!track) return null;

  const state: PatientCycleState | undefined = (store.patientCycleStates || []).find(
    (s: PatientCycleState) => s.patientId === patientId && s.trackId === trackId
  );

  return resolveNextCycleStep(track, state);
}

function generateQueueCode(existingBlocks: ClinicDayBlock[], hourSlot: number, kind: DayBlockKind): string {
  if (kind === 'urgent') {
    const count = existingBlocks.filter((b) => b.kind === 'urgent').length + 1;
    return `U-${String(count).padStart(2, '0')}`;
  }
  if (kind === 'medical_rep') {
    const count = existingBlocks.filter((b) => b.kind === 'medical_rep').length + 1;
    return `REP-${count}`;
  }
  if (kind === 'break') return 'BRK';

  const waveLetters = ['A', 'B', 'C', 'D', 'E', 'F'];
  const letter = waveLetters[Math.max(0, Math.min(waveLetters.length - 1, hourSlot - 17))] || 'Q';
  const countInWave = existingBlocks.filter((b) => b.hourSlot === hourSlot && b.kind === 'cycle_step').length + 1;
  return `${letter}-${String(countInWave).padStart(2, '0')}`;
}

export async function bookSmartTimelineSlot(input: {
  clinicId: string;
  dateKey?: string;
  hourSlot: number;
  startMin?: number;
  kind: DayBlockKind;
  patientId?: string | null;
  patientName?: string;
  trackId?: string;
  customDurationMin?: number;
  customFeeEgp?: number;
  paymentStatus?: PaymentStatus;
  notes?: string;
  arrivedNow?: boolean;
}): Promise<{ block: ClinicDayBlock; snapshot: RegistrationHubSnapshot }> {
  const store = ensureInitializedStore();
  const clinics: ClinicConfig[] = store.clinics;
  const clinic = clinics.find((c) => c.id === input.clinicId) || clinics[0];
  const dateKey = input.dateKey || getTodayDateKey();
  const currentHour = getDefaultCurrentHour(clinic);

  const clinicBlocks: ClinicDayBlock[] = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => b.clinicId === clinic.id && b.dateKey === dateKey
  );

  // Enforce clinic caps for medical reps and urgent cases
  if (input.kind === 'medical_rep') {
    const repCount = clinicBlocks.filter((b) => b.kind === 'medical_rep' && b.queueStatus !== 'cancelled').length;
    if (repCount >= clinic.maxMedRepsPerDay) {
      throw new Error(`Daily medical representative limit (${clinic.maxMedRepsPerDay}) reached for this clinic.`);
    }
  }
  if (input.kind === 'urgent') {
    const urgentInHour = clinicBlocks.filter(
      (b) => b.hourSlot === input.hourSlot && b.kind === 'urgent' && b.queueStatus !== 'cancelled'
    ).length;
    if (urgentInHour >= clinic.maxUrgentPerHour) {
      throw new Error(`Maximum urgent cases (${clinic.maxUrgentPerHour}/hr) reached for this wave.`);
    }
  }

  let resolvedPatient: Patient | null = null;
  if (input.patientId) {
    resolvedPatient = await getPatientById(input.patientId);
  }

  let stepIndex = 0;
  let stepLabelEn = 'Consultation';
  let stepLabelAr = 'كشف جديد';
  let durationMin = input.customDurationMin || 15;
  let feeEgp = input.customFeeEgp ?? 450;

  if (input.kind === 'cycle_step') {
    const tracks: VisitCycleTrack[] = store.visitCycleTracks || [];
    const track =
      tracks.find((t) => t.id === input.trackId) ||
      tracks.find((t) => t.clinicId === clinic.id && t.isDefault) ||
      tracks[0];
    if (track) {
      const state = input.patientId
        ? (store.patientCycleStates || []).find(
            (s: PatientCycleState) => s.patientId === input.patientId && s.trackId === track.id
          )
        : undefined;
      const resolved = resolveNextCycleStep(track, state);
      stepIndex = resolved.step.index;
      stepLabelEn = resolved.step.labelEn;
      stepLabelAr = resolved.step.labelAr;
      durationMin = input.customDurationMin ?? resolved.step.durationMin;
      feeEgp = input.customFeeEgp ?? resolved.step.feeEgp;
    }
  } else if (input.kind === 'urgent') {
    stepLabelEn = 'Urgent / Emergency';
    stepLabelAr = 'كشف مستعجل / طوارئ';
    durationMin = input.customDurationMin ?? 15;
    feeEgp = input.customFeeEgp ?? 650;
  } else if (input.kind === 'medical_rep') {
    stepLabelEn = 'Medical Rep Brief';
    stepLabelAr = 'مندوب دعاية طبية';
    durationMin = input.customDurationMin ?? 5;
    feeEgp = 0;
  } else if (input.kind === 'break') {
    stepLabelEn = 'Clinic / Prayer Break';
    stepLabelAr = 'استراحة / صلاة';
    durationMin = input.customDurationMin ?? 15;
    feeEgp = 0;
  }

  // Pick startMin inside the target hour (or borrow trailing tail of previous hour if target hour is full)
  let chosenHour = input.hourSlot;
  let chosenStart = input.startMin;
  if (chosenStart == null) {
    const grid = buildVerticalDayGrid(clinicBlocks, clinic.startHour, clinic.endHour);
    const row = grid.find((r) => r.hourSlot === input.hourSlot);
    const matchingGap = row?.freeSegments.find((g) => g.durationMin >= durationMin);
    if (matchingGap) {
      chosenStart = matchingGap.startMin;
    } else if (row && row.freeSegments.length > 0) {
      // Use partial tail in target hour and seamlessly spill into next hour!
      chosenStart = row.freeSegments[row.freeSegments.length - 1].startMin;
    } else {
      // Target hour is 60/60 full — check if previous hour has trailing free tail to borrow!
      const prevRow = grid.find((r) => r.hourSlot === input.hourSlot - 1);
      const prevTail = prevRow?.freeSegments.find((g) => g.endMin === 60);
      if (prevTail && prevTail.durationMin >= 5) {
        chosenHour = prevRow!.hourSlot;
        chosenStart = prevTail.startMin;
      } else {
        chosenStart = 0;
      }
    }
  }

  let queueStatus: ClinicDayBlock['queueStatus'] = 'booked';
  if (input.kind === 'break') {
    queueStatus = 'completed';
  } else if (input.arrivedNow) {
    queueStatus = chosenHour > currentHour ? 'early_arrival' : 'arrived';
  }

  const paymentStatus: PaymentStatus =
    input.paymentStatus || (feeEgp === 0 ? 'free_followup' : 'unpaid');

  const newBlock: ClinicDayBlock = {
    id: `blk-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    orgId: clinic.orgId,
    clinicId: clinic.id,
    dateKey,
    hourSlot: chosenHour,
    startMin: Math.max(0, Math.min(55, chosenStart)),
    durationMin: Math.max(5, Math.min(120, durationMin)),
    kind: input.kind,
    patientId: resolvedPatient?.id ?? input.patientId ?? null,
    patientName:
      resolvedPatient?.name ||
      input.patientName ||
      (input.kind === 'break' ? 'Clinic Break' : input.kind === 'medical_rep' ? 'Medical Representative' : 'Walk-in Patient'),
    guardianName: resolvedPatient?.guardianName ?? null,
    queueCode: generateQueueCode(clinicBlocks, input.hourSlot, input.kind),
    trackId: input.trackId || null,
    stepIndex,
    stepLabelEn,
    stepLabelAr,
    queueStatus,
    feeEgp,
    paymentStatus,
    notes: input.notes,
    createdAt: new Date().toISOString(),
  };

  const otherBlocks = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => !(b.clinicId === clinic.id && b.dateKey === dateKey)
  );
  const updatedClinicBlocks = repackContinuousStream(
    [...clinicBlocks, newBlock],
    chosenHour * 60,
    clinic.startHour,
    clinic.endHour
  );

  store.clinicDayBlocks = [...otherBlocks, ...updatedClinicBlocks];
  writeStore(store);

  const sql = getDb();
  if (sql) {
    try {
      const sqlRunner = sql as unknown as {
        query: (q: string, p: unknown[]) => Promise<unknown>;
      };
      await sqlRunner
        .query(
          `INSERT INTO clinic_day_blocks
           (id, org_id, clinic_id, date_key, hour_slot, start_min, duration_min, kind, patient_id, patient_name, guardian_name, queue_code, track_id, step_index, step_label_en, step_label_ar, queue_status, fee_egp, payment_status, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
          [
            newBlock.id,
            newBlock.orgId,
            newBlock.clinicId,
            newBlock.dateKey,
            newBlock.hourSlot,
            newBlock.startMin,
            newBlock.durationMin,
            newBlock.kind,
            newBlock.patientId,
            newBlock.patientName,
            newBlock.guardianName || null,
            newBlock.queueCode,
            newBlock.trackId || null,
            newBlock.stepIndex,
            newBlock.stepLabelEn,
            newBlock.stepLabelAr,
            newBlock.queueStatus,
            newBlock.feeEgp,
            newBlock.paymentStatus,
            newBlock.notes || null,
          ]
        )
        .catch(() => {});
    } catch {}
  }

  const snapshot = await getRegistrationHubSnapshot(clinic.id, dateKey);
  const persisted = snapshot.blocks.find((b) => b.id === newBlock.id) || newBlock;
  return { block: persisted, snapshot };
}

export async function resizeDayBlock(
  blockId: string,
  newDurationMin: number,
  clinicId: string
): Promise<RegistrationHubSnapshot> {
  const store = ensureInitializedStore();
  const clinic: ClinicConfig =
    (store.clinics || []).find((c: ClinicConfig) => c.id === clinicId) || store.clinics[0];
  const dateKey = getTodayDateKey();

  const clinicBlocks: ClinicDayBlock[] = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => b.clinicId === clinic.id && b.dateKey === dateKey
  );
  const otherBlocks = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => !(b.clinicId === clinic.id && b.dateKey === dateKey)
  );

  const updated = resizeBlockWithAutoRipple(
    clinicBlocks,
    blockId,
    newDurationMin,
    clinic.startHour,
    clinic.endHour
  );
  store.clinicDayBlocks = [...otherBlocks, ...updated];
  writeStore(store);
  return getRegistrationHubSnapshot(clinic.id, dateKey);
}

export async function moveDayBlock(
  blockId: string,
  targetHour: number,
  targetStartMin: number,
  clinicId: string
): Promise<RegistrationHubSnapshot> {
  const store = ensureInitializedStore();
  const clinic: ClinicConfig =
    (store.clinics || []).find((c: ClinicConfig) => c.id === clinicId) || store.clinics[0];
  const dateKey = getTodayDateKey();

  const clinicBlocks: ClinicDayBlock[] = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => b.clinicId === clinic.id && b.dateKey === dateKey
  );
  const otherBlocks = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => !(b.clinicId === clinic.id && b.dateKey === dateKey)
  );

  const updated = moveBlockToHourSlot(
    clinicBlocks,
    blockId,
    targetHour,
    targetStartMin,
    clinic.startHour,
    clinic.endHour
  );
  store.clinicDayBlocks = [...otherBlocks, ...updated];
  writeStore(store);
  return getRegistrationHubSnapshot(clinic.id, dateKey);
}

export async function adjustDayBlockStart(
  blockId: string,
  newAbsStartMin: number,
  mode: 'stretch_start' | 'shift_wave',
  clinicId: string
): Promise<RegistrationHubSnapshot> {
  const store = ensureInitializedStore();
  const clinic: ClinicConfig =
    (store.clinics || []).find((c: ClinicConfig) => c.id === clinicId) || store.clinics[0];
  const dateKey = getTodayDateKey();

  const clinicBlocks: ClinicDayBlock[] = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => b.clinicId === clinic.id && b.dateKey === dateKey
  );
  const otherBlocks = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => !(b.clinicId === clinic.id && b.dateKey === dateKey)
  );

  const updated = adjustBlockStartWithMagneticBorrow(
    clinicBlocks,
    blockId,
    newAbsStartMin,
    mode,
    clinic.startHour,
    clinic.endHour
  );
  store.clinicDayBlocks = [...otherBlocks, ...updated];
  writeStore(store);
  return getRegistrationHubSnapshot(clinic.id, dateKey);
}

export async function borrowFromPreviousHour(
  targetHour: number,
  minutesToBorrow: number,
  clinicId: string
): Promise<RegistrationHubSnapshot> {
  const store = ensureInitializedStore();
  const clinic: ClinicConfig =
    (store.clinics || []).find((c: ClinicConfig) => c.id === clinicId) || store.clinics[0];
  const dateKey = getTodayDateKey();

  const clinicBlocks: ClinicDayBlock[] = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => b.clinicId === clinic.id && b.dateKey === dateKey
  );
  const otherBlocks = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => !(b.clinicId === clinic.id && b.dateKey === dateKey)
  );

  const updated = borrowMinutesFromPreviousHour(
    clinicBlocks,
    targetHour,
    minutesToBorrow,
    clinic.startHour,
    clinic.endHour
  );
  store.clinicDayBlocks = [...otherBlocks, ...updated];
  writeStore(store);
  return getRegistrationHubSnapshot(clinic.id, dateKey);
}

export async function checkInAndCollectPayment(
  blockId: string,
  paymentStatus: PaymentStatus,
  clinicId: string
): Promise<RegistrationHubSnapshot> {
  const store = ensureInitializedStore();
  const clinic: ClinicConfig =
    (store.clinics || []).find((c: ClinicConfig) => c.id === clinicId) || store.clinics[0];
  const currentHour = getDefaultCurrentHour(clinic);

  store.clinicDayBlocks = (store.clinicDayBlocks || []).map((b: ClinicDayBlock) => {
    if (b.id !== blockId) return b;
    const isEarly = b.hourSlot > currentHour;
    return {
      ...b,
      queueStatus:
        b.queueStatus === 'in_progress' || b.queueStatus === 'completed'
          ? b.queueStatus
          : isEarly
          ? 'early_arrival'
          : 'arrived',
      paymentStatus: b.feeEgp === 0 ? 'free_followup' : paymentStatus,
    };
  });

  writeStore(store);
  return getRegistrationHubSnapshot(clinic.id, getTodayDateKey());
}

export async function startConsultationFromTimeline(
  blockId: string,
  clinicId: string
): Promise<RegistrationHubSnapshot> {
  const store = ensureInitializedStore();
  const clinic: ClinicConfig =
    (store.clinics || []).find((c: ClinicConfig) => c.id === clinicId) || store.clinics[0];
  const nowIso = new Date().toISOString();

  // Only one block in_progress at a time for this clinic
  const target = (store.clinicDayBlocks || []).find((b: ClinicDayBlock) => b.id === blockId);
  let linkedVisitId = target?.linkedVisitId || null;

  if (target?.patientId && !linkedVisitId) {
    try {
      const createdVisit = await createVisit({
        patientId: target.patientId,
        title: `${target.stepLabelEn} (${clinic.specialtyEn})`,
        visitType: target.stepLabelEn,
        reason: target.notes || clinic.nameEn,
        notes: `Queue ${target.queueCode} · Started via Clinic Day Timeline`,
        status: 'in-progress',
        stage: 'during',
        occurredAt: nowIso,
      });
      linkedVisitId = createdVisit.id;
    } catch (err) {
      console.warn('Could not auto-create linked Service 2 visit:', err);
    }
  }

  store.clinicDayBlocks = (store.clinicDayBlocks || []).map((b: ClinicDayBlock) => {
    if (b.clinicId !== clinic.id) return b;
    if (b.id === blockId) {
      return {
        ...b,
        queueStatus: 'in_progress',
        actualStart: b.actualStart || nowIso,
        linkedVisitId,
      };
    }
    return b;
  });

  writeStore(store);
  return getRegistrationHubSnapshot(clinic.id, getTodayDateKey());
}

export async function completeConsultationAndAdvanceQueue(
  blockId: string,
  clinicId: string,
  autoCallNext: boolean = true
): Promise<RegistrationHubSnapshot> {
  const store = ensureInitializedStore();
  const clinic: ClinicConfig =
    (store.clinics || []).find((c: ClinicConfig) => c.id === clinicId) || store.clinics[0];
  const dateKey = getTodayDateKey();
  const nowIso = new Date().toISOString();

  const target: ClinicDayBlock | undefined = (store.clinicDayBlocks || []).find(
    (b: ClinicDayBlock) => b.id === blockId
  );

  if (target) {
    // 1. Advance patient's visit cycle state if bound to a track
    if (target.patientId && target.trackId) {
      const track: VisitCycleTrack | undefined = (store.visitCycleTracks || []).find(
        (t: VisitCycleTrack) => t.id === target.trackId
      );
      if (track) {
        const existingIdx = (store.patientCycleStates || []).findIndex(
          (s: PatientCycleState) => s.patientId === target.patientId && s.trackId === track.id
        );
        const existingState = existingIdx >= 0 ? store.patientCycleStates[existingIdx] : null;
        const nextState = advanceCycleStateOnCompletion(
          track,
          existingState,
          target.stepIndex,
          target.patientId,
          clinic.orgId,
          nowIso
        );
        if (existingIdx >= 0) {
          store.patientCycleStates[existingIdx] = nextState;
        } else {
          store.patientCycleStates.push(nextState);
        }
      }
    }

    // 2. Mark current block completed
    store.clinicDayBlocks = (store.clinicDayBlocks || []).map((b: ClinicDayBlock) => {
      if (b.id !== blockId) return b;
      return {
        ...b,
        queueStatus: 'completed',
        actualStart: b.actualStart || nowIso,
        actualEnd: nowIso,
      };
    });
    writeStore(store);
  }

  // 3. Call next patient from System Door Queue if requested
  if (autoCallNext) {
    const clinicBlocks: ClinicDayBlock[] = (store.clinicDayBlocks || []).filter(
      (b: ClinicDayBlock) => b.clinicId === clinic.id && b.dateKey === dateKey
    );
    const door = computeSystemDoorQueue(clinicBlocks, getDefaultCurrentHour(clinic));
    if (door.waitingQueue.length > 0) {
      return startConsultationFromTimeline(door.waitingQueue[0].id, clinic.id);
    }
  }

  return getRegistrationHubSnapshot(clinic.id, dateKey);
}

export async function overrideQueueWithAudit(
  blockId: string,
  reason: string,
  performedBy: string,
  clinicId: string
): Promise<RegistrationHubSnapshot> {
  const store = ensureInitializedStore();
  const clinic: ClinicConfig =
    (store.clinics || []).find((c: ClinicConfig) => c.id === clinicId) || store.clinics[0];
  const block: ClinicDayBlock | undefined = (store.clinicDayBlocks || []).find(
    (b: ClinicDayBlock) => b.id === blockId
  );
  if (!block) {
    throw new Error('Block not found for override');
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Override reason is required for audit accountability');
  }

  const auditEntry: QueueOverrideAudit = {
    id: `ovr-${Date.now()}`,
    orgId: clinic.orgId,
    clinicId: clinic.id,
    blockId,
    patientName: block.patientName,
    reason: cleanReason,
    performedBy: performedBy || 'Receptionist',
    createdAt: new Date().toISOString(),
  };

  store.queueOverrideAudits = [auditEntry, ...(store.queueOverrideAudits || [])];

  // Move target to arrived (even if early) and promote to front of current wave
  const currentHour = getDefaultCurrentHour(clinic);
  store.clinicDayBlocks = (store.clinicDayBlocks || []).map((b: ClinicDayBlock) =>
    b.id === blockId
      ? {
          ...b,
          hourSlot: currentHour,
          queueStatus: 'arrived',
          notes: `${b.notes ? `${b.notes} · ` : ''}Override: ${cleanReason}`,
        }
      : b
  );
  writeStore(store);

  return startConsultationFromTimeline(blockId, clinic.id);
}

export async function upsertVisitCycleTrack(
  track: Omit<VisitCycleTrack, 'id' | 'orgId'> & { id?: string }
): Promise<RegistrationHubSnapshot> {
  const store = ensureInitializedStore();
  const tracks: VisitCycleTrack[] = store.visitCycleTracks || [];
  const normalizedSteps = track.steps.map((s, idx) => ({
    ...s,
    index: idx,
    durationMin: Math.max(5, Math.min(60, s.durationMin)),
    feeEgp: Math.max(0, s.feeEgp),
  }));

  if (track.id && tracks.some((t) => t.id === track.id)) {
    store.visitCycleTracks = tracks.map((t) =>
      t.id === track.id
        ? {
            ...t,
            nameEn: track.nameEn,
            nameAr: track.nameAr,
            steps: normalizedSteps,
            isDefault: track.isDefault,
          }
        : t
    );
  } else {
    const newTrack: VisitCycleTrack = {
      id: track.id || `track-${Date.now()}`,
      orgId: 'org-nile',
      clinicId: track.clinicId,
      nameEn: track.nameEn,
      nameAr: track.nameAr,
      steps: normalizedSteps,
      isDefault: track.isDefault,
    };
    store.visitCycleTracks = [...tracks, newTrack];
  }

  writeStore(store);
  return getRegistrationHubSnapshot(track.clinicId, getTodayDateKey());
}

export async function executeTimelineAICommand(
  commandText: string,
  clinicId: string
): Promise<{ snapshot: RegistrationHubSnapshot; summaryEn: string; summaryAr: string }> {
  const store = ensureInitializedStore();
  const clinic: ClinicConfig =
    (store.clinics || []).find((c: ClinicConfig) => c.id === clinicId) || store.clinics[0];
  const dateKey = getTodayDateKey();
  const currentHour = getDefaultCurrentHour(clinic);

  const clinicBlocks: ClinicDayBlock[] = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => b.clinicId === clinic.id && b.dateKey === dateKey
  );
  const otherBlocks = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) => !(b.clinicId === clinic.id && b.dateKey === dateKey)
  );

  const result = parseAndApplyTimelineCommand(
    commandText,
    clinicBlocks,
    clinic.id,
    dateKey,
    clinic.startHour,
    clinic.endHour,
    currentHour
  );

  store.clinicDayBlocks = [...otherBlocks, ...result.blocks];
  writeStore(store);

  const snapshot = await getRegistrationHubSnapshot(clinic.id, dateKey);
  return {
    snapshot,
    summaryEn: result.summaryEn,
    summaryAr: result.summaryAr,
  };
}

export async function getPatientActiveQueueStatus(
  patientId: string
): Promise<PatientQueueTrackerSnapshot | null> {
  const store = ensureInitializedStore();
  const patient = await getPatientById(patientId);
  if (!patient) return null;

  const dateKey = getTodayDateKey();
  const blocks: ClinicDayBlock[] = (store.clinicDayBlocks || []).filter(
    (b: ClinicDayBlock) =>
      b.patientId === patientId &&
      b.dateKey === dateKey &&
      b.queueStatus !== 'cancelled' &&
      b.queueStatus !== 'completed'
  );

  const activeBlock = blocks[0] || null;
  const clinics: ClinicConfig[] = store.clinics || [];
  const clinic = activeBlock
    ? clinics.find((c) => c.id === activeBlock.clinicId)
    : clinics[0];

  let patientsAhead = 0;
  let estimatedWaitMin = 0;
  if (activeBlock && clinic) {
    const clinicBlocks: ClinicDayBlock[] = (store.clinicDayBlocks || []).filter(
      (b: ClinicDayBlock) => b.clinicId === clinic.id && b.dateKey === dateKey
    );
    const ordered = clinicBlocks
      .filter(
        (b) =>
          b.kind !== 'break' &&
          b.queueStatus !== 'cancelled' &&
          b.queueStatus !== 'completed'
      )
      .sort((a, b) => (a.hourSlot !== b.hourSlot ? a.hourSlot - b.hourSlot : a.startMin - b.startMin));

    const idx = ordered.findIndex((b) => b.id === activeBlock.id);
    if (idx > 0) {
      const aheadList = ordered.slice(0, idx);
      patientsAhead = aheadList.length;
      estimatedWaitMin = aheadList.reduce((sum, b) => sum + b.durationMin, 0);
    }
  }

  const tracks: VisitCycleTrack[] = (store.visitCycleTracks || []).filter(
    (t: VisitCycleTrack) => !clinic || t.clinicId === clinic.id
  );
  const nextEligibleSteps = tracks.map((t) => {
    const state = (store.patientCycleStates || []).find(
      (s: PatientCycleState) => s.patientId === patientId && s.trackId === t.id
    );
    return resolveNextCycleStep(t, state);
  });

  return {
    patientId: patient.id,
    patientName: patient.name,
    activeBlock,
    clinicNameEn: clinic?.nameEn,
    clinicNameAr: clinic?.nameAr,
    doctorNameEn: clinic?.doctorNameEn,
    doctorNameAr: clinic?.doctorNameAr,
    patientsAhead,
    estimatedWaitMin,
    nextEligibleSteps,
  };
}

export async function getPatientFamilyMembers(primaryPatientId: string): Promise<Patient[]> {
  const all = await getPatients();
  const primary = all.find((p) => p.id === primaryPatientId);
  const dependents = all.filter((p) => p.guardianId === primaryPatientId);
  return primary ? [primary, ...dependents] : dependents;
}

/**
 * Human-like AI Receptionist Bot Turn:
 * Grounded in live 2D timeline availability, patient family records, and custom visit cycles.
 */
export async function handleReceptionistBotTurn(input: {
  message: string;
  clinicId: string;
  locale: 'en' | 'ar';
}): Promise<{
  replyText: string;
  bookedBlock?: ClinicDayBlock;
  snapshot: RegistrationHubSnapshot;
}> {
  const snapshot = await getRegistrationHubSnapshot(input.clinicId);
  const patients = await getPatients();
  const text = input.message.trim();
  const lower = text.toLowerCase();

  const matchedPatient =
    patients.find(
      (p) =>
        text.includes(p.name) ||
        lower.includes(p.name.toLowerCase().split(' ')[0]) ||
        (p.phone && text.includes(p.phone.replace(/\s+/g, '')))
    ) || null;

  const isBookingIntent =
    lower.includes('book') ||
    lower.includes('appointment') ||
    lower.includes('schedule') ||
    text.includes('حجز') ||
    text.includes('احجز') ||
    text.includes('أحجز') ||
    text.includes('ميعاد') ||
    text.includes('موعد') ||
    text.includes('كشف') ||
    text.includes('متابعة') ||
    text.includes('إعادة');

  const isUrgent =
    lower.includes('urgent') ||
    lower.includes('pain') ||
    lower.includes('bleeding') ||
    text.includes('مستعجل') ||
    text.includes('طوارئ') ||
    text.includes('تعبان');

  // Parse requested hour if user mentioned one (e.g. "7", "8", "الساعة 7")
  const numMatches = text.match(/\d+/g)?.map((n) => parseInt(n, 10)) || [];
  let requestedHour: number | null = null;
  for (const n of numMatches) {
    const normalized = n >= 1 && n <= 11 && snapshot.activeClinic.startHour >= 12 ? n + 12 : n;
    if (normalized >= snapshot.activeClinic.startHour && normalized <= snapshot.activeClinic.endHour) {
      requestedHour = normalized;
      break;
    }
  }

  // Pick track matching prompt (pregnancy vs standard)
  const preferredTrack =
    snapshot.tracks.find((t) =>
      text.includes('حمل') || lower.includes('pregnan')
        ? t.id.includes('preg')
        : t.isDefault
    ) || snapshot.tracks[0];

  // If booking intent + patient identified, execute real booking directly on the 2D timeline!
  if (isBookingIntent && matchedPatient) {
    const resolvedStep = preferredTrack
      ? await previewPatientCycleStep(matchedPatient.id, preferredTrack.id)
      : null;
    const neededMin = isUrgent ? 15 : resolvedStep?.step.durationMin || 15;
    const targetRow =
      (requestedHour != null
        ? snapshot.rows.find((r) => r.hourSlot === requestedHour && r.totalFreeMin >= neededMin)
        : undefined) ||
      snapshot.rows.find((r) => r.hourSlot >= snapshot.currentHour && r.totalFreeMin >= neededMin) ||
      snapshot.rows.find((r) => r.totalFreeMin >= neededMin) ||
      snapshot.rows[snapshot.rows.length - 1];

    const startMin = targetRow.freeSegments.find((g) => g.durationMin >= neededMin)?.startMin ?? 0;

    const { block, snapshot: updatedSnapshot } = await bookSmartTimelineSlot({
      clinicId: snapshot.activeClinic.id,
      dateKey: snapshot.dateKey,
      hourSlot: targetRow.hourSlot,
      startMin,
      kind: isUrgent ? 'urgent' : 'cycle_step',
      patientId: matchedPatient.id,
      trackId: preferredTrack?.id,
      notes: 'Booked via AI Receptionist Bot',
    });

    const hourDisp = targetRow.hourSlot > 12 ? `${targetRow.hourSlot - 12}:${String(block.startMin).padStart(2, '0')} PM` : `${targetRow.hourSlot}:${String(block.startMin).padStart(2, '0')}`;
    const feeTextAr = block.feeEgp === 0 ? 'مجاناً (ضمن دورة المتابعة)' : `${block.feeEgp} ج.م كاش`;
    const feeTextEn = block.feeEgp === 0 ? 'Free (within Care Cycle)' : `${block.feeEgp} EGP cash`;

    const replyText =
      input.locale === 'ar'
        ? `أهلاً بك! تم حجز موعد ${matchedPatient.name} مع ${snapshot.activeClinic.doctorNameAr} الساعة ${hourDisp} (رقم الدور ${block.queueCode}).\nنوع الخطوة المحسوب تلقائياً: ${block.stepLabelAr} (${block.durationMin} دقيقة · ${feeTextAr}).`
        : `Booked ${matchedPatient.name} with ${snapshot.activeClinic.doctorNameEn} at ${hourDisp} (Queue ${block.queueCode}).\nAuto-resolved cycle step: ${block.stepLabelEn} (${block.durationMin} min · ${feeTextEn}).`;

    return { replyText, bookedBlock: block, snapshot: updatedSnapshot };
  }

  // Try optional Gemini live natural response when API key is configured
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const openSummary = snapshot.rows
        .map((r) => `${r.hourSlot}:00 -> ${r.totalFreeMin}m free`)
        .join(', ');
      const prompt = `You are a warm, concise Egyptian clinic receptionist assistant for ${snapshot.activeClinic.nameEn} (${snapshot.activeClinic.doctorNameEn}).
Live schedule gaps today: ${openSummary}.
Known patients in directory: ${patients.map((p) => p.name).join(', ')}.
User message (${input.locale}): "${text}".
Respond warmly in ${input.locale === 'ar' ? 'Egyptian Arabic' : 'English'} in 2-3 short sentences explaining available waves or asking for the patient's name to confirm booking.`;
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });
      if (response.text) {
        return { replyText: response.text.trim(), snapshot };
      }
    } catch {
      // Fall back to deterministic live schedule response
    }
  }

  const openWaves = snapshot.rows.filter((r) => r.hourSlot >= snapshot.currentHour && r.totalFreeMin >= 10);
  const wavesTextAr = openWaves
    .map((r) => `الساعة ${r.hourSlot > 12 ? r.hourSlot - 12 : r.hourSlot} م (متاح ${r.totalFreeMin} دقيقة)`)
    .join('، ');
  const wavesTextEn = openWaves
    .map((r) => `${r.hourSlot > 12 ? r.hourSlot - 12 : r.hourSlot}:00 PM (${r.totalFreeMin}m open)`)
    .join(', ');

  const replyText =
    input.locale === 'ar'
      ? `أهلاً بك في ${snapshot.activeClinic.nameAr}! المواعيد المتاحة اليوم هي: ${wavesTextAr || 'قائمة الانتظار فقط'}.\nاكتب اسم المريضة (مثال: "احجز متابعة حمل لفاطمة حسن الساعة 7") وهسجلك فوراً وأحسبلك إن كانت كشف أو إعادة مجانية.`
      : `Welcome to ${snapshot.activeClinic.nameEn}! Open waves today: ${wavesTextEn || 'Waitlist only'}.\nTell me the patient's name (e.g., "Book Fatma Hassan at 7 PM") and I will auto-resolve their visit cycle step and book the slot.`;

  return { replyText, snapshot };
}

/**
 * Service 1 Types — Smart Registration, Polyclinic Operations,
 * Customizable Visit Cycles, Wave-Locked Door Queue, and 2D Day Timeline.
 */

export interface ClinicConfig {
  id: string;
  orgId: string;
  nameEn: string;
  nameAr: string;
  specialtyEn: string;
  specialtyAr: string;
  doctorNameEn: string;
  doctorNameAr: string;
  startHour: number; // e.g. 17 (5:00 PM)
  endHour: number;   // e.g. 21 (9:00 PM..10:00 PM row)
  urgentBufferMinPerHour: number;
  maxUrgentPerHour: number;
  maxMedRepsPerDay: number;
}

export interface VisitCycleStep {
  index: number;
  labelEn: string;
  labelAr: string;
  durationMin: number;
  feeEgp: number;
  maxDaysWindow: number | null; // null = no expiry (start of cycle)
}

export interface VisitCycleTrack {
  id: string;
  orgId: string;
  clinicId: string;
  nameEn: string;
  nameAr: string;
  steps: VisitCycleStep[];
  isDefault: boolean;
}

export interface PatientCycleState {
  id: string;
  orgId: string;
  patientId: string;
  trackId: string;
  completedStepsInCycle: number;
  lastStepCompletedAt: string | null;
  cycleNumber: number;
  updatedAt: string;
}

export interface ResolvedCycleStep {
  trackId: string;
  trackNameEn: string;
  trackNameAr: string;
  step: VisitCycleStep;
  cycleNumber: number;
  totalStepsInTrack: number;
  isFreeFollowup: boolean;
  expiredWindowReset: boolean;
}

export type DayBlockKind = 'cycle_step' | 'urgent' | 'medical_rep' | 'break';

export type QueueDoorStatus =
  | 'booked'
  | 'arrived'
  | 'early_arrival'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export type PaymentStatus = 'unpaid' | 'paid_cash' | 'paid_wallet' | 'free_followup';

export interface ClinicDayBlock {
  id: string;
  orgId: string;
  clinicId: string;
  dateKey: string; // YYYY-MM-DD
  hourSlot: number; // e.g. 17 = 5:00 PM .. 5:59 PM
  startMin: number; // 0 .. 59
  durationMin: number; // 5 .. 60
  kind: DayBlockKind;
  patientId: string | null;
  patientName: string;
  guardianName?: string | null;
  queueCode: string; // e.g. A-01, U-01, R-01
  trackId?: string | null;
  stepIndex: number;
  stepLabelEn: string;
  stepLabelAr: string;
  queueStatus: QueueDoorStatus;
  feeEgp: number;
  paymentStatus: PaymentStatus;
  notes?: string;
  actualStart?: string | null;
  actualEnd?: string | null;
  linkedVisitId?: string | null;
  createdAt: string;
}

export interface FreeHourSegment {
  hourSlot: number;
  startMin: number;
  endMin: number;
  durationMin: number;
}

export interface TimelineBlockSlice {
  block: ClinicDayBlock;
  sliceStartMin: number; // 0..59 within this hour row
  sliceEndMin: number;   // 1..60 within this hour row
  sliceDurationMin: number;
  isContinuationFromPrev: boolean;
  spillsIntoNextMin: number;
}

export interface HourTimelineRow {
  hourSlot: number;
  blocks: ClinicDayBlock[];
  slices: TimelineBlockSlice[];
  freeSegments: FreeHourSegment[];
  totalBookedMin: number;
  totalFreeMin: number;
  breakMin: number;
  borrowedByPrevMin: number;
  spilledToNextMin: number;
  pullableFromPrevMin: number;
}

export interface CashLedgerSummary {
  paidCashTotal: number;
  paidWalletTotal: number;
  unpaidTotal: number;
  freeFollowupsCount: number;
  completedCount: number;
  urgentCount: number;
  medRepCount: number;
}

export interface QueueOverrideAudit {
  id: string;
  orgId: string;
  clinicId: string;
  blockId: string;
  patientName: string;
  reason: string;
  performedBy: string;
  createdAt: string;
}

export interface DoorQueueSnapshot {
  activeBlock: ClinicDayBlock | null;
  waitingQueue: ClinicDayBlock[];
  earlyHeldQueue: ClinicDayBlock[];
}

export interface BotChatTurn {
  id: string;
  role: 'user' | 'bot';
  text: string;
  timestamp: string;
  bookedBlockId?: string;
  actionSummary?: string;
}

export interface RegistrationHubSnapshot {
  clinics: ClinicConfig[];
  activeClinic: ClinicConfig;
  dateKey: string;
  currentHour: number;
  tracks: VisitCycleTrack[];
  rows: HourTimelineRow[];
  blocks: ClinicDayBlock[];
  doorQueue: DoorQueueSnapshot;
  cashLedger: CashLedgerSummary;
  overrides: QueueOverrideAudit[];
  patientCycleStates: PatientCycleState[];
}

export interface PatientQueueTrackerSnapshot {
  patientId: string;
  patientName: string;
  activeBlock: ClinicDayBlock | null;
  clinicNameEn?: string;
  clinicNameAr?: string;
  doctorNameEn?: string;
  doctorNameAr?: string;
  patientsAhead: number;
  estimatedWaitMin: number;
  nextEligibleSteps: ResolvedCycleStep[];
}

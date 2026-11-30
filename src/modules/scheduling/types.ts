import type { BookingMode, BookingRules } from '@/modules/config/schemas';

export type AppointmentStatus =
  | 'booked'
  | 'arrived'
  | 'waiting'
  | 'in_visit'
  | 'completed'
  | 'no_show'
  | 'cancelled';

export type AppointmentSource = 'secretary' | 'bot' | 'telegram' | 'whatsapp' | 'link' | 'rule';

export type ConfirmationState = 'confirmed' | 'pending_approval';

export type BookingOutcome = 'confirmed' | 'pending_approval' | 'rejected';

export type BookingReason =
  | 'past'
  | 'too_far'
  | 'no_hours'
  | 'day_off'
  | 'slot_unavailable'
  | 'over_capacity'
  | 'min_notice'
  | 'duplicate_contact'
  | 'slot_taken';

export interface WorkingBlock {
  id: string;
  providerId: string;
  branchId: string;
  weekday: number;
  startTime: string;
  endTime: string;
  bookingMode: BookingMode;
  capacity: number | null;
}

export interface ExceptionWindow {
  providerId: string | null;
  branchId: string | null;
  startsAt: Date;
  endsAt: Date;
  type: 'off' | 'reduced_hours' | 'extra_session';
}

export interface BusyAppointment {
  providerId: string;
  branchId: string;
  startAt: Date;
  endAt: Date;
  status: AppointmentStatus;
  bookingMode: BookingMode;
  contactId: string | null;
  isUrgent: boolean;
}

export interface AvailabilityOption {
  blockId: string;
  mode: BookingMode;
  startAt: Date;
  endAt: Date;
  remaining: number;
}

export interface SchedulingContext {
  dateKey: string;
  todayKey: string;
  now: Date;
  providerId: string;
  branchId: string;
  durationMin: number;
  rules: BookingRules;
  isUrgent: boolean;
  contactId: string | null;
  blocks: WorkingBlock[];
  exceptions: ExceptionWindow[];
  busy: BusyAppointment[];
}

export interface AvailabilityResult {
  options: AvailabilityOption[];
  blockedReason: BookingReason | null;
}

export interface BookingEvaluation {
  outcome: BookingOutcome;
  reasons: BookingReason[];
  option: AvailabilityOption | null;
}

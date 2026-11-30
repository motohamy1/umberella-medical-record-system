import type { AppointmentStatus } from './types';

export const STATUS_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  booked: ['arrived', 'waiting', 'cancelled', 'no_show'],
  arrived: ['waiting', 'in_visit', 'cancelled', 'no_show'],
  waiting: ['in_visit', 'cancelled', 'no_show'],
  in_visit: ['completed'],
  completed: [],
  no_show: ['booked'],
  cancelled: ['booked'],
};

export function canTransition(from: AppointmentStatus, to: AppointmentStatus): boolean {
  return STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

export const ACTIVE_STATUSES: AppointmentStatus[] = ['booked', 'arrived', 'waiting', 'in_visit', 'completed'];

export function isActiveStatus(status: AppointmentStatus): boolean {
  return status !== 'cancelled' && status !== 'no_show';
}

import { z } from 'zod';

export const ClinicOrgTypeSchema = z.enum(['solo', 'multi_branch', 'center']);
export type ClinicOrgType = z.infer<typeof ClinicOrgTypeSchema>;

export const BookingModeSchema = z.enum(['slots', 'queue', 'hybrid', 'waves']);
export type BookingMode = z.infer<typeof BookingModeSchema>;

export const ExceptionTypeSchema = z.enum(['off', 'reduced_hours', 'extra_session']);
export type ExceptionType = z.infer<typeof ExceptionTypeSchema>;

export const RuleScopeTypeSchema = z.enum(['org', 'provider', 'branch']);
export type RuleScopeType = z.infer<typeof RuleScopeTypeSchema>;

export const BotAutonomyLevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type BotAutonomyLevel = z.infer<typeof BotAutonomyLevelSchema>;

export const TimeHHMMSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM in 24-hour format');

export function parseTimeToMinutes(hhmm: string): number {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((hhmm || '').trim());
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function isOvernightShift(startTime: string, endTime: string): boolean {
  return parseTimeToMinutes(endTime) < parseTimeToMinutes(startTime);
}

export function getShiftDurationMinutes(startTime: string, endTime: string): number {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (end === start) return 0;
  return end > start ? end - start : end + 1440 - start;
}

/**
 * Valid shifts either close later the same day OR extend past midnight up to 6:00 AM next day
 * (max 18 hours total), preventing accidental inverted daytime inputs like 21:00 -> 17:00.
 */
export function isValidWorkingShift(startTime: string, endTime: string): boolean {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (start === end) return false;
  if (end > start) return true;
  return end <= 360 && end + 1440 - start <= 18 * 60;
}

export const FollowupPolicyModeSchema = z.enum([
  'free_within_days',
  'reduced_fee',
  'custom_price',
  'same_as_consultation',
]);
export type FollowupPolicyMode = z.infer<typeof FollowupPolicyModeSchema>;

export const BookingRulesSchema = z.object({
  daily_capacity: z.number().int().min(1).max(500).default(25),
  urgent_reserved: z.number().int().min(0).max(50).default(3),
  min_notice_minutes: z.number().int().min(0).max(10080).default(60),
  max_days_ahead: z.number().int().min(1).max(365).default(21),
  followup_free_within_days: z.number().int().min(0).max(90).default(14),
  allow_overbook: z.boolean().default(false),
  buffer_minutes_between_visits: z.number().int().min(0).max(60).default(0),
});
export type BookingRules = z.infer<typeof BookingRulesSchema>;

export const TemplateVisitTypeSchema = z.object({
  nameAr: z.string().min(1),
  nameEn: z.string().min(1),
  durationMin: z.number().int().min(5).max(240),
  priceEgp: z.number().int().min(0).max(100000),
  color: z.string().min(4).max(20).default('oklch(0.662 0.203 77.336)'),
  requiresPriorVisit: z.boolean().default(false),
  bookableByBot: z.boolean().default(true),
});
export type TemplateVisitType = z.infer<typeof TemplateVisitTypeSchema>;

export const TemplateRuleSchema = z.object({
  key: z.string().min(1),
  event: z.enum([
    'booking_created',
    'booking_cancelled',
    'day_started',
    'delay_reported',
    'no_show',
    'visit_completed',
    'day_ended',
    'reminder_due',
  ]),
  labelAr: z.string().min(1),
  labelEn: z.string().min(1),
  condition: z.record(z.string(), z.unknown()).default({}),
  action: z.record(z.string(), z.unknown()).default({}),
  enabled: z.boolean().default(true),
});

export const SpecialtyTemplatePayloadSchema = z.object({
  key: z.string().min(2).max(40).regex(/^[a-z0-9_]+$/),
  nameAr: z.string().min(1),
  nameEn: z.string().min(1),
  icon: z.string().min(1).default('stethoscope'),
  defaultVisitTypes: z.array(TemplateVisitTypeSchema).min(1),
  defaultBookingRules: BookingRulesSchema,
  defaultRules: z.array(TemplateRuleSchema).default([]),
  defaultCustomFields: z
    .array(
      z.object({
        entity: z.enum(['contact', 'patient', 'appointment']),
        fieldKey: z.string().min(1),
        labelAr: z.string().min(1),
        labelEn: z.string().min(1),
        schema: z.record(z.string(), z.unknown()),
      })
    )
    .default([]),
});
export type SpecialtyTemplatePayload = z.infer<typeof SpecialtyTemplatePayloadSchema>;

export const CreateBranchSchema = z.object({
  nameAr: z.string().trim().min(2, 'Arabic branch name is required'),
  nameEn: z.string().trim().min(2, 'English branch name is required'),
  area: z.string().trim().optional(),
  address: z.string().trim().optional(),
  mapUrl: z.string().trim().url().optional().or(z.literal('')),
  phone: z.string().trim().optional(),
});
export type CreateBranchInput = z.infer<typeof CreateBranchSchema>;

export const CreateProviderSchema = z.object({
  displayNameAr: z.string().trim().min(2, 'Arabic provider name is required'),
  displayNameEn: z.string().trim().min(2, 'English provider name is required'),
  specialtyId: z.string().trim().optional().nullable(),
  languages: z.array(z.string()).min(1).default(['ar', 'en']),
  phone: z.string().trim().optional(),
  branchIds: z.array(z.string()).default([]),
});
export type CreateProviderInput = z.infer<typeof CreateProviderSchema>;

export const CreateVisitTypeSchema = z.object({
  providerId: z.string().trim().optional().nullable(),
  nameAr: z.string().trim().min(1),
  nameEn: z.string().trim().min(1),
  durationMin: z.number().int().min(5).max(240),
  priceEgp: z.number().int().min(0).max(100000),
  color: z.string().default('oklch(0.662 0.203 77.336)'),
  requiresPriorVisit: z.boolean().default(false),
  bookableByBot: z.boolean().default(true),
});
export type CreateVisitTypeInput = z.infer<typeof CreateVisitTypeSchema>;

export const CreateWorkingHoursSchema = z
  .object({
    providerId: z.string().min(1),
    branchId: z.string().min(1),
    weekday: z.number().int().min(0).max(6),
    startTime: TimeHHMMSchema,
    endTime: TimeHHMMSchema,
    bookingMode: BookingModeSchema.default('slots'),
    capacity: z.number().int().min(1).max(200).nullable().optional(),
  })
  .refine((v) => isValidWorkingShift(v.startTime, v.endTime), {
    message: 'Closing time must be after opening time (or up to 6:00 AM next day for overnight shifts)',
    path: ['endTime'],
  });
export type CreateWorkingHoursInput = z.infer<typeof CreateWorkingHoursSchema>;

export const UpdateWorkingHoursSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startTime: TimeHHMMSchema,
    endTime: TimeHHMMSchema,
    bookingMode: BookingModeSchema.default('slots'),
    capacity: z.number().int().min(1).max(200).nullable().optional(),
  })
  .refine((v) => isValidWorkingShift(v.startTime, v.endTime), {
    message: 'Closing time must be after opening time (or up to 6:00 AM next day for overnight shifts)',
    path: ['endTime'],
  });
export type UpdateWorkingHoursInput = z.infer<typeof UpdateWorkingHoursSchema>;

export const BulkSetWorkingHoursSchema = z
  .object({
    providerId: z.string().min(1),
    branchId: z.string().min(1),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1),
    startTime: TimeHHMMSchema,
    endTime: TimeHHMMSchema,
    bookingMode: BookingModeSchema.default('slots'),
    capacity: z.number().int().min(1).max(200).nullable().optional(),
  })
  .refine((v) => isValidWorkingShift(v.startTime, v.endTime), {
    message: 'Closing time must be after opening time (or up to 6:00 AM next day for overnight shifts)',
    path: ['endTime'],
  });
export type BulkSetWorkingHoursInput = z.infer<typeof BulkSetWorkingHoursSchema>;

export const CreateScheduleExceptionSchema = z
  .object({
    providerId: z.string().optional().nullable(),
    branchId: z.string().optional().nullable(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    exceptionType: ExceptionTypeSchema,
    reason: z.string().trim().optional(),
  })
  .refine((v) => new Date(v.endsAt).getTime() > new Date(v.startsAt).getTime(), {
    message: 'Exception end must be after start',
    path: ['endsAt'],
  });
export type CreateScheduleExceptionInput = z.infer<typeof CreateScheduleExceptionSchema>;

export const UpdateAutomationSettingsSchema = z.object({
  botAutonomyLevel: BotAutonomyLevelSchema,
  remindersEnabled: z.boolean(),
  reminderHoursBefore: z.number().int().min(1).max(168),
  notifyOnDelay: z.boolean(),
  delayThresholdMin: z.number().int().min(5).max(180),
  followupPolicyMode: FollowupPolicyModeSchema.optional().default('custom_price'),
  followupPriceEgp: z.number().int().min(0).max(100000).optional().default(0),
  reminder24hEnabled: z.boolean().optional().default(true),
  reminder2hEnabled: z.boolean().optional().default(true),
  queueTwoAheadEnabled: z.boolean().optional().default(true),
  queueNextEnabled: z.boolean().optional().default(true),
  staffMobileBriefEnabled: z.boolean().optional().default(false),
  staffEndOfShiftDigestEnabled: z.boolean().optional().default(true),
  secretaryCanViewClinical: z.boolean().optional().default(false),
  botWelcomeAr: z.string().trim().max(500).nullable().optional(),
  botWelcomeEn: z.string().trim().max(500).nullable().optional(),
});
export type UpdateAutomationSettingsInput = z.infer<typeof UpdateAutomationSettingsSchema>;

export const UpdateOrganizationSchema = z.object({
  name: z.string().trim().min(2),
  type: ClinicOrgTypeSchema,
  defaultLocale: z.enum(['ar', 'en']),
});
export type UpdateOrganizationInput = z.infer<typeof UpdateOrganizationSchema>;

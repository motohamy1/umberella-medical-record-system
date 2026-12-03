import { z } from 'zod';
import {
  BookingModeSchema,
  BookingRulesSchema,
  BotAutonomyLevelSchema,
  ClinicOrgTypeSchema,
  FollowupPolicyModeSchema,
  TimeHHMMSchema,
} from '@/modules/config/schemas';

export const OnboardingStepSchema = z.enum([
  'specialty',
  'shape',
  'branches',
  'providers',
  'hours',
  'visit_types',
  'rules',
  'review',
]);
export type OnboardingStep = z.infer<typeof OnboardingStepSchema>;

export const OnboardingModeSchema = z.enum(['guided', 'conversational']);
export type OnboardingMode = z.infer<typeof OnboardingModeSchema>;

export const DraftBranchSchema = z.object({
  tempId: z.string().min(1),
  nameAr: z.string().min(1),
  nameEn: z.string().min(1),
  area: z.string().optional().default(''),
  address: z.string().optional().default(''),
  phone: z.string().optional().default(''),
});

export const DraftProviderSchema = z.object({
  tempId: z.string().min(1),
  displayNameAr: z.string().min(1),
  displayNameEn: z.string().min(1),
  branchTempIds: z.array(z.string()).default([]),
});

export const DraftWorkingHourSchema = z.object({
  tempId: z.string().min(1),
  providerTempId: z.string().min(1),
  branchTempId: z.string().min(1),
  weekday: z.number().int().min(0).max(6),
  startTime: TimeHHMMSchema,
  endTime: TimeHHMMSchema,
  bookingMode: BookingModeSchema.default('slots'),
  capacity: z.number().int().min(1).max(200).nullable().optional(),
});

export const DraftVisitTypeSchema = z.object({
  tempId: z.string().min(1),
  nameAr: z.string().min(1),
  nameEn: z.string().min(1),
  durationMin: z.number().int().min(5).max(240).default(15),
  priceEgp: z.number().int().min(0).max(100000).default(0),
  color: z.string().default('oklch(0.662 0.203 77.336)'),
  requiresPriorVisit: z.boolean().default(false),
  bookableByBot: z.boolean().default(true),
});

export const DraftStaffInviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(['admin', 'doctor', 'secretary', 'nurse']),
});

export const ClinicOperatingProfileSchema = z.object({
  orgName: z.string().default(''),
  orgType: ClinicOrgTypeSchema.default('solo'),
  defaultLocale: z.enum(['ar', 'en']).default('ar'),
  specialtyKey: z.string().default(''),
  branches: z.array(DraftBranchSchema).default([]),
  providers: z.array(DraftProviderSchema).default([]),
  workingHours: z.array(DraftWorkingHourSchema).default([]),
  visitTypes: z.array(DraftVisitTypeSchema).default([]),
  bookingRules: BookingRulesSchema.default({
    daily_capacity: 25,
    urgent_reserved: 3,
    min_notice_minutes: 60,
    max_days_ahead: 21,
    followup_free_within_days: 14,
    allow_overbook: false,
    buffer_minutes_between_visits: 0,
  }),
  automationSettings: z
    .object({
      botAutonomyLevel: BotAutonomyLevelSchema.default(2),
      remindersEnabled: z.boolean().default(true),
      reminderHoursBefore: z.number().int().min(1).max(168).default(24),
      notifyOnDelay: z.boolean().default(true),
      delayThresholdMin: z.number().int().min(5).max(180).default(20),
      followupPolicyMode: FollowupPolicyModeSchema.default('custom_price'),
      followupPriceEgp: z.number().int().min(0).max(100000).default(0),
    })
    .default({
      botAutonomyLevel: 2,
      remindersEnabled: true,
      reminderHoursBefore: 24,
      notifyOnDelay: true,
      delayThresholdMin: 20,
      followupPolicyMode: 'custom_price',
      followupPriceEgp: 0,
    }),
  staffInvites: z.array(DraftStaffInviteSchema).default([]),
});

export type ClinicOperatingProfile = z.infer<typeof ClinicOperatingProfileSchema>;

export interface OnboardingTranscriptTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: string;
}

export function createEmptyDraftProfile(): ClinicOperatingProfile {
  return ClinicOperatingProfileSchema.parse({});
}

export interface TrialStatus {
  isExpired: boolean;
  isReadOnly: boolean;
  daysRemaining: number;
  trialEndsAt: string;
}

export function computeTrialStatus(
  trialEndsAt: Date | string,
  now: Date = new Date()
): TrialStatus {
  const end = typeof trialEndsAt === 'string' ? new Date(trialEndsAt) : trialEndsAt;
  const diffMs = end.getTime() - now.getTime();
  const isExpired = diffMs <= 0;
  const daysRemaining = isExpired ? 0 : Math.ceil(diffMs / 86_400_000);
  return {
    isExpired,
    isReadOnly: isExpired,
    daysRemaining,
    trialEndsAt: end.toISOString(),
  };
}

export interface WeekPreviewDay {
  weekday: number;
  labelAr: string;
  labelEn: string;
  sessions: Array<{
    providerName: string;
    branchName: string;
    startTime: string;
    endTime: string;
    bookingMode: string;
    capacity: number | null;
  }>;
}

const WEEKDAY_LABELS = [
  { weekday: 6, labelAr: 'السبت', labelEn: 'Saturday' },
  { weekday: 0, labelAr: 'الأحد', labelEn: 'Sunday' },
  { weekday: 1, labelAr: 'الاثنين', labelEn: 'Monday' },
  { weekday: 2, labelAr: 'الثلاثاء', labelEn: 'Tuesday' },
  { weekday: 3, labelAr: 'الأربعاء', labelEn: 'Wednesday' },
  { weekday: 4, labelAr: 'الخميس', labelEn: 'Thursday' },
  { weekday: 5, labelAr: 'الجمعة', labelEn: 'Friday' },
];

export function generateWeekPreview(
  profile: ClinicOperatingProfile,
  locale: 'ar' | 'en' = 'ar'
): WeekPreviewDay[] {
  return WEEKDAY_LABELS.map((day) => {
    const matching = profile.workingHours
      .filter((wh) => wh.weekday === day.weekday)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    return {
      ...day,
      sessions: matching.map((wh) => {
        const prv = profile.providers.find((p) => p.tempId === wh.providerTempId);
        const br = profile.branches.find((b) => b.tempId === wh.branchTempId);
        return {
          providerName: prv
            ? locale === 'ar'
              ? prv.displayNameAr
              : prv.displayNameEn
            : locale === 'ar'
            ? 'الطبيب'
            : 'Provider',
          branchName: br
            ? locale === 'ar'
              ? br.nameAr
              : br.nameEn
            : locale === 'ar'
            ? 'الفرع الرئيسي'
            : 'Main Branch',
          startTime: wh.startTime,
          endTime: wh.endTime,
          bookingMode: wh.bookingMode,
          capacity: wh.capacity ?? null,
        };
      }),
    };
  });
}

export function listMissingProfileItems(
  profile: ClinicOperatingProfile,
  locale: 'ar' | 'en'
): string[] {
  const missing: string[] = [];
  if (!profile.orgName.trim()) {
    missing.push(locale === 'ar' ? 'اسم العيادة' : 'Clinic name');
  }
  if (profile.branches.length === 0) {
    missing.push(locale === 'ar' ? 'فرع واحد على الأقل' : 'At least one branch');
  }
  if (profile.providers.length === 0) {
    missing.push(locale === 'ar' ? 'طبيب واحد على الأقل' : 'At least one provider');
  }
  if (profile.workingHours.length === 0) {
    missing.push(locale === 'ar' ? 'مواعيد العمل' : 'Working hours');
  }
  if (profile.visitTypes.length === 0) {
    missing.push(locale === 'ar' ? 'أنواع الكشف والمدة' : 'Visit types and durations');
  }
  return missing;
}

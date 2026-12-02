import { z } from 'zod';
import {
  BookingModeSchema,
  BotAutonomyLevelSchema,
  FollowupPolicyModeSchema,
  TimeHHMMSchema,
} from '@/modules/config/schemas';

export const CopilotOperationSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('update_working_hours'),
    weekday: z.number().int().min(0).max(6),
    startTime: TimeHHMMSchema,
    endTime: TimeHHMMSchema,
    bookingMode: BookingModeSchema.default('slots'),
    capacity: z.number().int().min(1).max(200).nullable().optional(),
  }),
  z.object({
    type: z.literal('upsert_visit_type'),
    nameAr: z.string().min(1),
    nameEn: z.string().min(1),
    durationMin: z.number().int().min(5).max(240),
    priceEgp: z.number().int().min(0).max(100000),
    requiresPriorVisit: z.boolean().optional().default(false),
    bookableByBot: z.boolean().optional().default(true),
  }),
  z.object({
    type: z.literal('update_booking_rules'),
    daily_capacity: z.number().int().min(1).max(500).optional(),
    urgent_reserved: z.number().int().min(0).max(50).optional(),
    buffer_minutes_between_visits: z.number().int().min(0).max(60).optional(),
    allow_overbook: z.boolean().optional(),
    min_notice_minutes: z.number().int().min(0).max(10080).optional(),
    max_days_ahead: z.number().int().min(1).max(365).optional(),
  }),
  z.object({
    type: z.literal('update_followup_policy'),
    followupPolicyMode: FollowupPolicyModeSchema,
    followupPriceEgp: z.number().int().min(0).max(100000).default(0),
    followupFreeWithinDays: z.number().int().min(0).max(90).optional(),
  }),
  z.object({
    type: z.literal('update_notification_prefs'),
    reminder24hEnabled: z.boolean().optional(),
    reminder2hEnabled: z.boolean().optional(),
    queueTwoAheadEnabled: z.boolean().optional(),
    queueNextEnabled: z.boolean().optional(),
    staffMobileBriefEnabled: z.boolean().optional(),
    botAutonomyLevel: BotAutonomyLevelSchema.optional(),
  }),
  z.object({
    type: z.literal('report_delay'),
    delayMin: z.number().int().min(5).max(240),
    dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
  z.object({
    type: z.literal('insert_break'),
    startTime: TimeHHMMSchema.optional(),
    durationMin: z.number().int().min(5).max(90).default(15),
    label: z.string().optional(),
  }),
  z.object({
    type: z.literal('reschedule_after_hour'),
    fromHour: z.number().int().min(0).max(23),
    targetDateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reason: z.string().optional(),
  }),
  z.object({
    type: z.literal('cancel_day'),
    dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reason: z.string().optional(),
  }),
  z.object({
    type: z.literal('daily_brief'),
  }),
]);

export type CopilotOperation = z.infer<typeof CopilotOperationSchema>;

export const CopilotProposalSchema = z.object({
  replyAr: z.string(),
  replyEn: z.string(),
  transcript: z.string().optional().nullable(),
  operations: z.array(CopilotOperationSchema).default([]),
  summaryBulletsAr: z.array(z.string()).default([]),
  summaryBulletsEn: z.array(z.string()).default([]),
  requiresConfirmation: z.boolean().default(false),
});

export type CopilotProposal = z.infer<typeof CopilotProposalSchema>;

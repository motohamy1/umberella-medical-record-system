import type { BotAutonomyLevel } from '@/modules/config/schemas';

export type RuleEventType =
  | 'booking_created'
  | 'booking_cancelled'
  | 'day_started'
  | 'delay_reported'
  | 'no_show'
  | 'visit_completed'
  | 'day_ended'
  | 'reminder_due';

export interface ClinicRule {
  id: string;
  orgId: string;
  key: string;
  event: RuleEventType;
  labelAr: string;
  labelEn: string;
  condition: Record<string, unknown>;
  action: Record<string, unknown>;
  enabled: boolean;
}

export interface RuleEvaluationContext {
  event: RuleEventType;
  delayMinutes?: number;
  autonomyLevel?: BotAutonomyLevel;
  isUrgent?: boolean;
  hasException?: boolean;
}

export interface TriggeredRuleAction {
  ruleId: string;
  ruleKey: string;
  actionType: string;
  params: Record<string, unknown>;
}

export function evaluateRules(
  rulesList: ClinicRule[],
  ctx: RuleEvaluationContext
): TriggeredRuleAction[] {
  const triggered: TriggeredRuleAction[] = [];

  for (const rule of rulesList) {
    if (!rule.enabled || rule.event !== ctx.event) continue;

    const cond = rule.condition || {};
    if (
      typeof cond.min_delay_minutes === 'number' &&
      (ctx.delayMinutes ?? 0) < cond.min_delay_minutes
    ) {
      continue;
    }
    if (
      typeof cond.autonomy_level === 'number' &&
      ctx.autonomyLevel !== cond.autonomy_level
    ) {
      continue;
    }
    if (typeof cond.is_urgent === 'boolean' && Boolean(ctx.isUrgent) !== cond.is_urgent) {
      continue;
    }

    const actionType =
      typeof rule.action?.type === 'string' ? rule.action.type : 'notify_staff';
    triggered.push({
      ruleId: rule.id,
      ruleKey: rule.key,
      actionType,
      params: rule.action || {},
    });
  }

  return triggered;
}

/**
 * Policy check per AGENT_BRIEF.md §8:
 * - Cancelling a whole day / mass reschedule ALWAYS requires human approval at every autonomy level.
 * - Level 1: all bot bookings require approval.
 * - Level 2 (default): auto within rules; exceptions require approval.
 * - Level 3: fully automatic for individual bookings/reschedules.
 */
export function requiresHumanApproval(params: {
  actionType: 'approve_booking' | 'cancel_day' | 'bulk_reschedule' | 'urgent_overbook';
  autonomyLevel: BotAutonomyLevel;
  passedAllRules: boolean;
}): boolean {
  if (params.actionType === 'cancel_day' || params.actionType === 'bulk_reschedule') {
    return true;
  }
  if (params.autonomyLevel === 1) return true;
  if (params.autonomyLevel === 2) return !params.passedAllRules || params.actionType === 'urgent_overbook';
  return false;
}

export const DEFAULT_UNDO_WINDOW_MINUTES = 10;

export function isWithinUndoWindow(
  eventCreatedAt: Date | string,
  now: Date = new Date(),
  windowMinutes: number = DEFAULT_UNDO_WINDOW_MINUTES
): boolean {
  const createdMs =
    typeof eventCreatedAt === 'string' ? new Date(eventCreatedAt).getTime() : eventCreatedAt.getTime();
  if (Number.isNaN(createdMs)) return false;
  const ageMs = now.getTime() - createdMs;
  return ageMs >= 0 && ageMs <= windowMinutes * 60_000;
}

export const STARTER_ORG_RULES: Array<{
  key: string;
  event: RuleEventType;
  labelAr: string;
  labelEn: string;
  condition: Record<string, unknown>;
  action: Record<string, unknown>;
}> = [
  {
    key: 'delay_notify_contacts',
    event: 'delay_reported',
    labelAr: 'لو الدكتور اتأخر أكتر من 20 دقيقة → بلّغ المرضى القادمين بالوقت الجديد',
    labelEn: 'If doctor is late > 20 min → notify upcoming patients with shifted time',
    condition: { min_delay_minutes: 20 },
    action: { type: 'notify_affected_contacts' },
  },
  {
    key: 'noshow_advance_queue',
    event: 'no_show',
    labelAr: 'لو مريض محضرش → قدّم الدور تلقائياً وبلّغ اللي بعده',
    labelEn: 'On no-show → advance queue and notify next patient',
    condition: {},
    action: { type: 'notify_next_in_queue' },
  },
  {
    key: 'reminder_24h',
    event: 'reminder_due',
    labelAr: 'تذكير واحد قبل الموعد بـ 24 ساعة',
    labelEn: 'Send one reminder 24 hours before appointment',
    condition: { hours_before: 24 },
    action: { type: 'send_reminder' },
  },
];

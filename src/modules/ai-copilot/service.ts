import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { requireDb } from '@/data/db';
import {
  AI_MAX_AUDIO_BYTES,
  GEMINI_STABLE_MODELS,
  assertBase64PayloadWithinLimit,
  extractJsonFromLlmText,
  scrubClinicalPii,
  withTimeout,
} from '@/lib/ai/safety';
import { withDbRetry } from '@/lib/resilience/dbRetry';
import {
  createVisitType,
  createWorkingHours,
  getClinicConfigurationSnapshot,
  upsertAutomationSettings,
  upsertOrgBookingRules,
} from '@/modules/config/repository';
import type { StaffRole } from '@/lib/auth/role';
import { formatCairoTime, getCairoDateKey } from '@/lib/timezone';
import { reportDoctorDelay, requestCancelDay } from '@/modules/automation/disruptions';
import { insertClinicBreak } from '@/modules/scheduling/repository';
import { sendPatientChannelMessage } from '@/modules/channels/dispatcher';
import {
  CopilotProposalSchema,
  type CopilotOperation,
  type CopilotProposal,
} from './schemas';
import { filterOperationsByRole, heuristicPlanStaffCopilot } from './heuristic';

export { filterOperationsByRole, heuristicPlanStaffCopilot };

type Row = Record<string, unknown>;
interface SqlRunner {
  query: (text: string, params?: unknown[]) => Promise<Row[]>;
}
function runner(): SqlRunner {
  const base = requireDb() as unknown as SqlRunner;
  return {
    query: (text, params) => withDbRetry(() => base.query(text, params)),
  };
}

export async function planStaffCopilotTurn(params: {
  orgId: string;
  role: StaffRole;
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
  locale: 'ar' | 'en';
}): Promise<CopilotProposal> {
  assertBase64PayloadWithinLimit(params.audioBase64, AI_MAX_AUDIO_BYTES, 'copilot_audio');
  const today = getCairoDateKey();
  const cfg = await getClinicConfigurationSnapshot(params.orgId);
  const scrubbedText = params.text ? scrubClinicalPii(params.text) : '';

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const rawText = scrubbedText || (params.audioBase64 ? 'ملخص اليوم' : '');
    const plan = heuristicPlanStaffCopilot({ text: rawText, locale: params.locale, todayKey: today });
    return { ...plan, operations: filterOperationsByRole(plan.operations, params.role) };
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const systemPrompt = `You are an intelligent Egyptian clinic operations assistant for doctors and secretaries.
You understand Egyptian Arabic (العامية المصرية), Franco-Arabic, and English fluently.
Never assume follow-up visits are free unless the doctor explicitly says free. Always refer to breaks neutrally as "Break / استراحة" (never religious labels). Do not include personal patient names, addresses, or phone numbers in responses.
Current Clinic Config:
- Org: ${cfg.organization.name}
- Today (Cairo): ${today}
- Visit Types: ${cfg.visitTypes.map((v) => `${v.nameAr} (${v.durationMin}m, ${v.priceEgp} EGP)`).join(', ')}
- Follow-up Policy: ${cfg.automationSettings.followupPolicyMode} (${cfg.automationSettings.followupPriceEgp} EGP)
- Booking Rules: ${JSON.stringify(cfg.bookingRules)}

If audio is provided, transcribe it first into "transcript" (omitting personal identifiers) and parse the doctor's intent.
Return ONLY valid JSON matching:
{
  "replyAr": string,
  "replyEn": string,
  "transcript": string | null,
  "operations": Array<CopilotOperation>,
  "summaryBulletsAr": string[],
  "summaryBulletsEn": string[],
  "requiresConfirmation": boolean
}
Allowed operation "type" values: update_working_hours, upsert_visit_type, update_booking_rules, update_followup_policy, update_notification_prefs, report_delay, insert_break, reschedule_after_hour, cancel_day, daily_brief.`;

    const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
    if (params.audioBase64) {
      parts.push({
        inlineData: {
          data: params.audioBase64,
          mimeType: params.audioMimeType || 'audio/webm',
        },
      });
    }
    if (scrubbedText) {
      parts.push({ text: scrubbedText });
    } else if (params.audioBase64) {
      parts.push({ text: 'Transcribe this voice note from the doctor/staff and extract any clinic customization or schedule change operations.' });
    }

    for (const model of GEMINI_STABLE_MODELS) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model,
            contents: [{ role: 'user', parts }],
            config: {
              systemInstruction: systemPrompt,
              responseMimeType: 'application/json',
              temperature: 0.2,
            },
          }),
          18000,
          `copilot:${model}`
        );

        if (response.text) {
          const parsed = CopilotProposalSchema.parse(extractJsonFromLlmText(response.text));
          return {
            ...parsed,
            operations: filterOperationsByRole(parsed.operations, params.role),
          };
        }
      } catch {
        continue;
      }
    }

    const rawText = scrubbedText || 'ملخص اليوم';
    const plan = heuristicPlanStaffCopilot({ text: rawText, locale: params.locale, todayKey: today });
    return { ...plan, operations: filterOperationsByRole(plan.operations, params.role) };
  } catch {
    const rawText = scrubbedText || 'ملخص اليوم';
    const plan = heuristicPlanStaffCopilot({ text: rawText, locale: params.locale, todayKey: today });
    return { ...plan, operations: filterOperationsByRole(plan.operations, params.role) };
  }
}

export async function applyCopilotOperations(params: {
  orgId: string;
  role: StaffRole;
  actor: string;
  operations: CopilotOperation[];
  branchId?: string;
}): Promise<{
  appliedCount: number;
  notifiedPatients: number;
  messagesAr: string[];
  messagesEn: string[];
}> {
  const allowedOps = filterOperationsByRole(params.operations, params.role);
  const cfg = await getClinicConfigurationSnapshot(params.orgId);
  const branchId = params.branchId || cfg.branches[0]?.id || '';
  const providerId = cfg.providers[0]?.id || '';
  const today = getCairoDateKey();

  let appliedCount = 0;
  let notifiedPatients = 0;
  const messagesAr: string[] = [];
  const messagesEn: string[] = [];

  for (const op of allowedOps) {
    if (op.type === 'daily_brief') {
      const rows = await runner().query(
        `SELECT status, COUNT(*)::int AS cnt FROM appointments
         WHERE org_id = $1 AND session_date = $2 GROUP BY status`,
        [params.orgId, today]
      );
      const summary = rows.map((r) => `${r.status}: ${r.cnt}`).join(' · ') || 'لا توجد مواعيد اليوم';
      messagesAr.push(`ملخص اليوم (${today}): ${summary}`);
      messagesEn.push(`Today (${today}): ${summary}`);
      continue;
    }

    if (op.type === 'update_working_hours' && branchId && providerId) {
      await createWorkingHours(params.orgId, {
        providerId,
        branchId,
        weekday: op.weekday,
        startTime: op.startTime,
        endTime: op.endTime,
        bookingMode: op.bookingMode,
        capacity: op.capacity ?? null,
      });
      appliedCount++;
      messagesAr.push(`تم تحديث مواعيد العمل (${op.startTime}–${op.endTime}).`);
      messagesEn.push(`Updated working hours (${op.startTime}–${op.endTime}).`);
    } else if (op.type === 'upsert_visit_type') {
      await createVisitType(params.orgId, {
        nameAr: op.nameAr,
        nameEn: op.nameEn,
        durationMin: op.durationMin,
        priceEgp: op.priceEgp,
        color: 'oklch(0.662 0.203 77.336)',
        requiresPriorVisit: op.requiresPriorVisit ?? false,
        bookableByBot: op.bookableByBot ?? true,
      });
      appliedCount++;
      messagesAr.push(`تم إضافة نوع الزيارة: ${op.nameAr} (${op.priceEgp} ج.م).`);
      messagesEn.push(`Added visit type: ${op.nameEn} (${op.priceEgp} EGP).`);
    } else if (op.type === 'update_booking_rules') {
      const nextRules = { ...cfg.bookingRules, ...op };
      delete (nextRules as Record<string, unknown>).type;
      await upsertOrgBookingRules(params.orgId, nextRules);
      appliedCount++;
      messagesAr.push('تم تحديث قواعد الحجز والطوارئ.');
      messagesEn.push('Updated booking and buffer rules.');
    } else if (op.type === 'update_followup_policy') {
      await upsertAutomationSettings(params.orgId, {
        ...cfg.automationSettings,
        followupPolicyMode: op.followupPolicyMode,
        followupPriceEgp: op.followupPriceEgp,
      });
      if (op.followupFreeWithinDays !== undefined) {
        await upsertOrgBookingRules(params.orgId, {
          ...cfg.bookingRules,
          followup_free_within_days: op.followupFreeWithinDays,
        });
      }
      appliedCount++;
      messagesAr.push('تم تحديث سياسة تسعير الاستشارة / الإعادة.');
      messagesEn.push('Updated follow-up pricing policy.');
    } else if (op.type === 'update_notification_prefs') {
      await upsertAutomationSettings(params.orgId, {
        ...cfg.automationSettings,
        ...(op.reminder24hEnabled !== undefined ? { reminder24hEnabled: op.reminder24hEnabled } : {}),
        ...(op.reminder2hEnabled !== undefined ? { reminder2hEnabled: op.reminder2hEnabled } : {}),
        ...(op.queueTwoAheadEnabled !== undefined ? { queueTwoAheadEnabled: op.queueTwoAheadEnabled } : {}),
        ...(op.queueNextEnabled !== undefined ? { queueNextEnabled: op.queueNextEnabled } : {}),
        ...(op.staffMobileBriefEnabled !== undefined
          ? { staffMobileBriefEnabled: op.staffMobileBriefEnabled }
          : {}),
        ...(op.botAutonomyLevel !== undefined ? { botAutonomyLevel: op.botAutonomyLevel } : {}),
      });
      appliedCount++;
      messagesAr.push('تم تحديث إعدادات الإشعارات والتشغيل الذكي.');
      messagesEn.push('Updated dynamic notification preferences.');
    } else if (op.type === 'report_delay' && branchId && providerId) {
      const res = await reportDoctorDelay({
        orgId: params.orgId,
        branchId,
        providerId,
        dateKey: op.dateKey || today,
        delayMin: op.delayMin,
        actor: params.actor,
      });
      appliedCount++;
      notifiedPatients += res.notifiedCount;
      messagesAr.push(`تم تسجيل تأخير ${res.delayMin} دقيقة وإشعار ${res.notifiedCount} مريض.`);
      messagesEn.push(`Recorded ${res.delayMin}m delay and notified ${res.notifiedCount} patients.`);
    } else if (op.type === 'insert_break' && branchId && providerId) {
      const fromTime = op.startTime || '19:00';
      const fromIso = `${today}T${fromTime}:00+02:00`;
      const res = await insertClinicBreak({
        orgId: params.orgId,
        branchId,
        providerId,
        dateKey: today,
        fromIso,
        durationMin: op.durationMin,
        label: op.label || 'Break / استراحة',
        actor: params.actor,
      });
      appliedCount++;
      messagesAr.push(`تمت إضافة استراحة ${op.durationMin} دقيقة وترحيل ${res.shiftedCount} مواعيد.`);
      messagesEn.push(`Inserted ${op.durationMin}m break and shifted ${res.shiftedCount} appointments.`);
    } else if (op.type === 'reschedule_after_hour' && branchId) {
      const cutoffIso = `${today}T${String(op.fromHour).padStart(2, '0')}:00:00+02:00`;
      const shifted = await runner().query(
        `UPDATE appointments a
         SET session_date = $4,
             start_at = start_at + (($4::date - $3::date) * INTERVAL '1 day'),
             end_at = end_at + (($4::date - $3::date) * INTERVAL '1 day'),
             updated_at = NOW()
         FROM contacts c
         WHERE a.contact_id = c.id
           AND a.org_id = $1 AND a.branch_id = $2 AND a.session_date = $3
           AND a.start_at >= $5::timestamptz
           AND a.status IN ('booked', 'arrived', 'waiting')
         RETURNING a.id, a.contact_id, a.start_at, c.name AS contact_name, c.phone AS contact_phone`,
        [params.orgId, branchId, today, op.targetDateKey, cutoffIso]
      );
      for (const r of shifted) {
        const tStr = formatCairoTime(r.start_at as string, 'ar');
        await sendPatientChannelMessage({
          orgId: params.orgId,
          contactId: r.contact_id as string,
          contactPhone: r.contact_phone as string,
          appointmentId: r.id as string,
          reason: 'schedule_rescheduled',
          text: `عذراً يا ${r.contact_name}، لظرف طارئ عند الطبيب تم نقل موعدك إلى يوم ${op.targetDateKey} الساعة ${tStr}. لو الموعد الجديد غير مناسب تقدر تغيره أو تلغيه من هنا.`,
        });
        notifiedPatients++;
      }
      appliedCount++;
      messagesAr.push(`تم ترحيل ${shifted.length} مواعيد إلى ${op.targetDateKey} وإشعار المرضى.`);
      messagesEn.push(`Rescheduled ${shifted.length} appointments to ${op.targetDateKey} and notified patients.`);
    } else if (op.type === 'cancel_day' && branchId && providerId) {
      await requestCancelDay({
        orgId: params.orgId,
        branchId,
        providerId,
        dateKey: op.dateKey,
        reason: op.reason,
        requestedBy: params.actor,
      });
      appliedCount++;
      messagesAr.push(`تم إنشاء طلب إلغاء ليوم ${op.dateKey}.`);
      messagesEn.push(`Created cancellation request for ${op.dateKey}.`);
    }
  }

  // Record audit log entry if mutations happened
  if (appliedCount > 0) {
    await runner().query(
      `INSERT INTO appointment_events (id, org_id, appointment_id, event_type, actor, payload)
       SELECT $1, $2, id, 'copilot_customized', $3, $4::jsonb
       FROM appointments WHERE org_id = $2 LIMIT 1`,
      [
        `evt-${crypto.randomBytes(6).toString('hex')}`,
        params.orgId,
        params.actor,
        JSON.stringify({ appliedCount, ops: allowedOps.map((o) => o.type) }),
      ]
    ).catch(() => {});
  }

  return { appliedCount, notifiedPatients, messagesAr, messagesEn };
}

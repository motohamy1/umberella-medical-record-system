import { computeStaffPermissions, type StaffRole } from '@/lib/auth/role';
import { addDaysToDateKey, getCairoDateKey } from '@/lib/timezone';
import {
  CopilotProposalSchema,
  type CopilotOperation,
  type CopilotProposal,
} from './schemas';

const WEEKDAY_PATTERNS: Array<{ regex: RegExp; weekday: number; ar: string; en: string }> = [
  { regex: /سبت|sabt|sat(?:urday)?/i, weekday: 6, ar: 'السبت', en: 'Saturday' },
  { regex: /أحد|احد|حد|sun(?:day)?/i, weekday: 0, ar: 'الأحد', en: 'Sunday' },
  { regex: /إثنين|اثنين|اتنين|mon(?:day)?/i, weekday: 1, ar: 'الاثنين', en: 'Monday' },
  { regex: /ثلاثاء|تلات|tue(?:sday)?/i, weekday: 2, ar: 'الثلاثاء', en: 'Tuesday' },
  { regex: /أربعاء|اربعاء|أربع|wed(?:nesday)?/i, weekday: 3, ar: 'الأربعاء', en: 'Wednesday' },
  { regex: /خميس|thu(?:rsday)?/i, weekday: 4, ar: 'الخميس', en: 'Thursday' },
  { regex: /جمعة|جمعه|fri(?:day)?/i, weekday: 5, ar: 'الجمعة', en: 'Friday' },
];

function isRuleCustomizationOp(op: CopilotOperation): boolean {
  return (
    op.type === 'update_working_hours' ||
    op.type === 'upsert_visit_type' ||
    op.type === 'update_booking_rules' ||
    op.type === 'update_followup_policy' ||
    op.type === 'update_notification_prefs'
  );
}

export function filterOperationsByRole(
  operations: CopilotOperation[],
  role: StaffRole
): CopilotOperation[] {
  const perms = computeStaffPermissions(role);
  return operations.filter((op) => {
    if (isRuleCustomizationOp(op)) return perms.canCustomizeClinicRules;
    if (op.type === 'daily_brief') return perms.canUseCopilotBriefs;
    return perms.canUseCopilotSchedule;
  });
}

export function heuristicPlanStaffCopilot(params: {
  text: string;
  locale: 'ar' | 'en';
  todayKey?: string;
}): CopilotProposal {
  const text = params.text.trim();
  const today = params.todayKey || getCairoDateKey();
  const ops: CopilotOperation[] = [];
  const bulletsAr: string[] = [];
  const bulletsEn: string[] = [];

  if (/هتأخر|هتاخر|متأخر|متاخر|تأخير|تاخير|running late|delay/i.test(text)) {
    let delayMin = 30;
    const minMatch = text.match(/(\d+)\s*(?:دقيقة|دقايق|دقائق|min)/i);
    if (minMatch) delayMin = Math.max(5, Math.min(240, Number(minMatch[1])));
    else if (/نص ساعة|نصف ساعة|half/i.test(text)) delayMin = 30;
    else if (/ربع ساعة|quarter/i.test(text)) delayMin = 15;
    else if (/ساعة|ساعه|hour/i.test(text)) delayMin = 60;

    ops.push({ type: 'report_delay', delayMin, dateKey: today });
    bulletsAr.push(`تسجيل تأخير ${delayMin} دقيقة وإشعار المرضى المتأثرين`);
    bulletsEn.push(`Record ${delayMin}-minute delay and notify affected patients`);
  }

  if (/بريك|استراحة|استراحه|break/i.test(text)) {
    const durMatch = text.match(/(\d+)\s*(?:دقيقة|دقايق|دقائق|min)/i);
    const durationMin = durMatch ? Math.max(5, Math.min(90, Number(durMatch[1]))) : 15;
    const hourMatch = text.match(/(?:الساعة|ساعة|at)\s*(\d{1,2})/i);
    let startTime: string | undefined;
    if (hourMatch) {
      let h = Number(hourMatch[1]);
      if (h >= 1 && h <= 11) h += 12;
      startTime = `${String(h).padStart(2, '0')}:00`;
    }
    ops.push({ type: 'insert_break', durationMin, startTime, label: 'Break / استراحة' });
    bulletsAr.push(`إضافة استراحة ${durationMin} دقيقة وترحيل المواعيد التالية`);
    bulletsEn.push(`Insert ${durationMin}m break and shift downstream appointments`);
  }

  const freeDaysMatch = text.match(/(?:إعادة|اعادة|استشارة|متابعة|follow.?up).*(?:مجان|بلاش|free).*?(\d+)\s*(?:يوم|أيام|ايام|day)/i);
  const paidFollowupMatch = text.match(/(?:إعادة|اعادة|استشارة|متابعة|follow.?up)\s*(?:بـ?|ب)?\s*(\d{2,4})\s*(?:جنيه|ج\.م|egp)?/i);
  if (freeDaysMatch) {
    const days = Number(freeDaysMatch[1]);
    ops.push({
      type: 'update_followup_policy',
      followupPolicyMode: 'free_within_days',
      followupPriceEgp: 0,
      followupFreeWithinDays: days,
    });
    bulletsAr.push(`تحديد الإعادة مجانية خلال ${days} يوم`);
    bulletsEn.push(`Set follow-up free within ${days} days`);
  } else if (paidFollowupMatch) {
    const price = Number(paidFollowupMatch[1]);
    ops.push({
      type: 'update_followup_policy',
      followupPolicyMode: 'custom_price',
      followupPriceEgp: price,
    });
    bulletsAr.push(`تعديل سعر الاستشارة / الإعادة إلى ${price} جنيه`);
    bulletsEn.push(`Set follow-up / retake fee to ${price} EGP`);
  }

  const reschedMatch = text.match(/(?:انقل|رحّل|رحل|أجل|move|reschedule).*(?:بعد|from|after)\s*(?:الساعة|ساعة)?\s*(\d{1,2})/i);
  if (reschedMatch) {
    let fromHour = Number(reschedMatch[1]);
    if (fromHour >= 1 && fromHour <= 11) fromHour += 12;
    const targetDateKey = /بكرة|غدا|tomorrow/i.test(text) ? addDaysToDateKey(today, 1) : addDaysToDateKey(today, 1);
    ops.push({
      type: 'reschedule_after_hour',
      fromHour,
      targetDateKey,
      reason: 'Doctor schedule adjustment',
    });
    bulletsAr.push(`نقل الحالات بعد الساعة ${fromHour}:00 إلى ${targetDateKey} وإشعار المرضى`);
    bulletsEn.push(`Move appointments after ${fromHour}:00 to ${targetDateKey} and notify patients`);
  }

  const matchedDays = WEEKDAY_PATTERNS.filter((d) => d.regex.test(text));
  const timeMatch = text.match(/(?:من|from)\s*(\d{1,2})\s*(?:لـ|ل|إلى|الى|to|-)\s*(\d{1,2})/i);
  if (matchedDays.length > 0 && (timeMatch || /بالدور|ميعاد|موجات|queue|slots|waves|hybrid/i.test(text))) {
    let h1 = timeMatch ? Number(timeMatch[1]) : 18;
    let h2 = timeMatch ? Number(timeMatch[2]) : 22;
    if (h1 >= 1 && h1 <= 11) h1 += 12;
    if (h2 >= 1 && h2 <= 11) h2 += 12;
    if (h2 <= h1) h2 = Math.min(23, h1 + 4);
    const startTime = `${String(h1).padStart(2, '0')}:00`;
    const endTime = `${String(h2).padStart(2, '0')}:00`;
    const bookingMode = /بالدور|queue/i.test(text)
      ? 'queue'
      : /موجات|waves/i.test(text)
        ? 'waves'
        : /مختلط|hybrid/i.test(text)
          ? 'hybrid'
          : 'slots';

    for (const d of matchedDays) {
      ops.push({
        type: 'update_working_hours',
        weekday: d.weekday,
        startTime,
        endTime,
        bookingMode,
      });
      bulletsAr.push(`تحديث شيفت ${d.ar}: ${startTime}–${endTime} (${bookingMode})`);
      bulletsEn.push(`Update ${d.en}: ${startTime}–${endTime} (${bookingMode})`);
    }
  }

  const urgentMatch = text.match(/(?:طوارئ|احتياطي|emergenc)\D*(\d+)/i);
  const bufferMatch = text.match(/(?:فاصل|بريك بين|buffer)\D*(\d+)/i);
  if (urgentMatch || bufferMatch) {
    ops.push({
      type: 'update_booking_rules',
      ...(urgentMatch ? { urgent_reserved: Math.min(20, Number(urgentMatch[1])) } : {}),
      ...(bufferMatch ? { buffer_minutes_between_visits: Math.min(60, Number(bufferMatch[1])) } : {}),
    });
    if (urgentMatch) {
      bulletsAr.push(`تخصيص ${urgentMatch[1]} أماكن احتياطي للطوارئ`);
      bulletsEn.push(`Reserve ${urgentMatch[1]} urgent slots`);
    }
    if (bufferMatch) {
      bulletsAr.push(`إضافة فاصل ${bufferMatch[1]} دقيقة بين الحالات`);
      bulletsEn.push(`Add ${bufferMatch[1]}m buffer between visits`);
    }
  }

  if (/ملخص.*واتساب|whatsapp.*brief|تذكير.*الطبيب/i.test(text)) {
    const off = /وقف|إلغاء|الغاء|disable|off/i.test(text);
    ops.push({ type: 'update_notification_prefs', staffMobileBriefEnabled: !off });
    bulletsAr.push(off ? 'إيقاف ملخصات الواتساب للطبيب' : 'تفعيل ملخصات الحالات على واتساب الطبيب');
    bulletsEn.push(off ? 'Disable mobile exam-room WhatsApp briefs' : 'Enable mobile exam-room WhatsApp briefs');
  }

  if (/إلغاء اليوم|الغاء اليوم|الغي اليوم|cancel today|cancel day/i.test(text)) {
    ops.push({ type: 'cancel_day', dateKey: today, reason: 'Doctor requested day cancellation' });
    bulletsAr.push(`إرسال طلب إلغاء يوم ${today} للموافقة وإبلاغ المرضى`);
    bulletsEn.push(`Request day cancellation for ${today} and notify patients`);
  }

  if (ops.length === 0 || /ملخص|تقرير|كام حالة|summary|brief|status/i.test(text)) {
    if (ops.length === 0) ops.push({ type: 'daily_brief' });
  }

  const hasMutation = ops.some((o) => o.type !== 'daily_brief');
  return CopilotProposalSchema.parse({
    replyAr: hasMutation
      ? 'جهزتلك التعديلات المقترحة بناءً على كلامك. راجع الملخص واضغط تنفيذ للتطبيق فوراً.'
      : 'ده ملخص وضع العيادة اليوم.',
    replyEn: hasMutation
      ? 'Here are the proposed clinic updates based on your request. Review and click Apply to commit.'
      : "Here is today's clinic operational summary.",
    transcript: text,
    operations: ops,
    summaryBulletsAr: bulletsAr,
    summaryBulletsEn: bulletsEn,
    requiresConfirmation: hasMutation,
  });
}

import { GoogleGenAI } from '@google/genai';
import {
  ClinicOperatingProfileSchema,
  listMissingProfileItems,
  type ClinicOperatingProfile,
} from './schemas';
import type { BookingMode } from '@/modules/config/schemas';

export interface ExtractionResult {
  updatedProfile: ClinicOperatingProfile;
  reply: string;
  usedModel: string;
}

const AR_WEEKDAYS: Array<{ regex: RegExp; weekday: number }> = [
  { regex: /(?:^|[\s،,])و?(?:ال)?سبت(?=$|[\s،,.])|\bsat(?:urday)?\b/i, weekday: 6 },
  { regex: /(?:^|[\s،,])و?(?:ال)?(?:أحد|احد|حد)(?=$|[\s،,.])|\bsun(?:day)?\b/i, weekday: 0 },
  { regex: /(?:^|[\s،,])و?(?:ال)?(?:إثنين|اثنين|اتنين|تنين)(?=$|[\s،,.])|\bmon(?:day)?\b/i, weekday: 1 },
  { regex: /(?:^|[\s،,])و?(?:ال)?(?:ثلاثاء|تلاتاء|تلات)(?=$|[\s،,.])|\btue(?:sday)?\b/i, weekday: 2 },
  { regex: /(?:^|[\s،,])و?(?:ال)?(?:أربعاء|اربعاء|أربع|اربع)(?=$|[\s،,.])|\bwed(?:nesday)?\b/i, weekday: 3 },
  { regex: /(?:^|[\s،,])و?(?:ال)?خميس(?=$|[\s،,.])|\bthu(?:rsday)?\b/i, weekday: 4 },
  { regex: /(?:^|[\s،,])و?(?:ال)?(?:جمعة|جمعه)(?=$|[\s،,.])|\bfri(?:day)?\b/i, weekday: 5 },
];

const SPECIALTY_KEYWORDS: Array<{ regex: RegExp; key: string }> = [
  { regex: /جلدية|جلديه|ليزر|تجميل|dermatolog/i, key: 'dermatology' },
  { regex: /أطفال|اطفال|حديثي الولادة|pediatric/i, key: 'pediatrics' },
  { regex: /نساء|توليد|حمل|سونار|obgyn|gynecolog/i, key: 'obgyn' },
  { regex: /باطنة|باطنه|سكر|ضغط|internal medicine/i, key: 'internal_medicine' },
  { regex: /أسنان|اسنان|dental|dentist/i, key: 'dental' },
  { regex: /عظام|مفاصل|orthopedic/i, key: 'orthopedics' },
];

function to24h(hour: number): string {
  const normalized = hour >= 1 && hour <= 11 ? hour + 12 : hour;
  const clamped = Math.max(0, Math.min(23, normalized));
  return `${String(clamped).padStart(2, '0')}:00`;
}

/**
 * Deterministic fallback extractor for Egyptian Arabic & English clinic descriptions.
 * Used when GEMINI_API_KEY is not available or for fast unit tests.
 */
export function heuristicExtractIntoProfile(
  current: ClinicOperatingProfile,
  message: string,
  locale: 'ar' | 'en'
): ExtractionResult {
  const next: ClinicOperatingProfile = structuredClone(current);
  const text = message.trim();

  // 1. Specialty key detection (maps to data-driven template keys)
  for (const sp of SPECIALTY_KEYWORDS) {
    if (sp.regex.test(text)) {
      next.specialtyKey = sp.key;
      break;
    }
  }

  // 2. Clinic shape
  if (/فرعين|فروع|2 branches|multi.?branch/i.test(text)) {
    next.orgType = 'multi_branch';
  } else if (/مركز|أطباء|دكاترة|center|multi.?doctor/i.test(text)) {
    next.orgType = 'center';
  }

  // 3. Booking mode
  let detectedMode: BookingMode = 'slots';
  if (/بالدور|أسبقية|اسبقية|queue|walk.?in/i.test(text)) {
    detectedMode = 'queue';
  } else if (/موجات|waves/i.test(text)) {
    detectedMode = 'waves';
  } else if (/هجين|hybrid/i.test(text)) {
    detectedMode = 'hybrid';
  }

  // 4. Branch area extraction (e.g., "في المعادي", "in Maadi")
  const branchMatch = text.match(/(?:في|فرع)\s+([^\s،,.]+(?:\s+[^\s،,.]+)?)|(?:in|branch)\s+([A-Za-z][A-Za-z\s]{1,20})/i);
  let branchTempId = next.branches[0]?.tempId;
  if (branchMatch) {
    const area = (branchMatch[1] || branchMatch[2] || '').trim().replace(/\s+(من|from|كل|every).*$/i, '');
    if (area && !next.branches.some((b) => b.area === area || b.nameAr.includes(area) || b.nameEn.includes(area))) {
      branchTempId = `br-${next.branches.length + 1}`;
      next.branches.push({
        tempId: branchTempId,
        nameAr: `فرع ${area}`,
        nameEn: `${area} Branch`,
        area,
        address: '',
        phone: '',
      });
    }
  }
  if (!branchTempId) {
    branchTempId = 'br-1';
    next.branches.push({
      tempId: branchTempId,
      nameAr: 'الفرع الرئيسي',
      nameEn: 'Main Branch',
      area: '',
      address: '',
      phone: '',
    });
  }
  if (next.branches.length > 1 && next.orgType === 'solo') {
    next.orgType = 'multi_branch';
  }

  // 5. Ensure at least one default provider exists if hours are being described
  let providerTempId = next.providers[0]?.tempId;
  if (!providerTempId) {
    providerTempId = 'prv-1';
    next.providers.push({
      tempId: providerTempId,
      displayNameAr: 'الطبيب الرئيسي',
      displayNameEn: 'Lead Physician',
      branchTempIds: next.branches.map((b) => b.tempId),
    });
  }

  // 6. Weekdays & time range ("من 6 لـ 10", "from 6 to 10")
  const detectedDays = AR_WEEKDAYS.filter((d) => d.regex.test(text)).map((d) => d.weekday);
  const timeMatch = text.match(/(?:من|from)\s*(\d{1,2})\s*(?:لـ|ل|إلى|الى|to|-)\s*(\d{1,2})/i);
  if (detectedDays.length > 0 && timeMatch) {
    const startTime = to24h(Number(timeMatch[1]));
    const endTime = to24h(Number(timeMatch[2]));
    if (endTime > startTime) {
      for (const wd of detectedDays) {
        const exists = next.workingHours.some(
          (w) => w.weekday === wd && w.branchTempId === branchTempId && w.startTime === startTime
        );
        if (!exists) {
          next.workingHours.push({
            tempId: `wh-${next.workingHours.length + 1}`,
            providerTempId,
            branchTempId,
            weekday: wd,
            startTime,
            endTime,
            bookingMode: detectedMode,
            capacity: 20,
          });
        }
      }
    }
  }

  // 7. Duration & free follow-up window
  let consultDuration = 15;
  if (/ربع ساعة|15\s*(?:دقيقة|min)/i.test(text)) consultDuration = 15;
  else if (/نص ساعة|30\s*(?:دقيقة|min)/i.test(text)) consultDuration = 30;
  else if (/تلت ساعة|20\s*(?:دقيقة|min)/i.test(text)) consultDuration = 20;
  else if (/10\s*(?:دقايق|دقائق|min)/i.test(text)) consultDuration = 10;

  const isExplicitlyFree = /مجان|بلاش|free follow/i.test(text);
  const priceFollowupMatch = text.match(/(?:استشارة|إعادة|اعادة|follow.?up)\s*(?:بـ?|ب)?\s*(\d{2,4})/i);
  const followupPrice = priceFollowupMatch ? Number(priceFollowupMatch[1]) : isExplicitlyFree ? 0 : 150;

  if (isExplicitlyFree && /أسبوعين|اسبوعين|14\s*(?:يوم|day)/i.test(text)) {
    next.bookingRules.followup_free_within_days = 14;
    next.automationSettings.followupPolicyMode = 'free_within_days';
    next.automationSettings.followupPriceEgp = 0;
  } else if (isExplicitlyFree && /أسبوع|اسبوع|7\s*(?:أيام|ايام|day)/i.test(text)) {
    next.bookingRules.followup_free_within_days = 7;
    next.automationSettings.followupPolicyMode = 'free_within_days';
    next.automationSettings.followupPriceEgp = 0;
  } else if (priceFollowupMatch) {
    next.automationSettings.followupPolicyMode = 'custom_price';
    next.automationSettings.followupPriceEgp = followupPrice;
    next.bookingRules.followup_free_within_days = 0;
  }

  if (next.visitTypes.length === 0 && (/كشف|استشارة|consult|follow/i.test(text) || detectedDays.length > 0)) {
    next.visitTypes.push({
      tempId: 'vt-1',
      nameAr: 'كشف جديد',
      nameEn: 'New Consultation',
      durationMin: consultDuration,
      priceEgp: 400,
      color: 'oklch(0.662 0.203 77.336)',
      requiresPriorVisit: false,
      bookableByBot: true,
    });
    if (/استشارة|إعادة|اعادة|follow/i.test(text)) {
      next.visitTypes.push({
        tempId: 'vt-2',
        nameAr: isExplicitlyFree ? 'استشارة مجانية' : 'إعادة / متابعة',
        nameEn: isExplicitlyFree ? 'Free Follow-up' : 'Follow-up / Retake',
        durationMin: Math.max(10, Math.round(consultDuration * 0.65)),
        priceEgp: followupPrice,
        color: '#A7C957',
        requiresPriorVisit: true,
        bookableByBot: true,
      });
    }
  }

  const missing = listMissingProfileItems(next, locale);
  const reply =
    missing.length === 0
      ? locale === 'ar'
        ? 'ممتاز! سجّلت كل بيانات عيادتك في المسودة. تقدر تراجع الجدول في خطوة المراجعة وتشغل العيادة فوراً.'
        : 'Great! Your clinic profile is ready. Open the Review step to inspect the week preview and launch.'
      : locale === 'ar'
      ? `تم تحديث ملف العيادة! لسه ناقصنا: ${missing.join('، ')}. تحب تقولي عليهم هنا ولا تكملهم في الخطوات؟`
      : `Profile updated! Still missing: ${missing.join(', ')}. Tell me here or fill them in Guided Steps.`;

  return {
    updatedProfile: ClinicOperatingProfileSchema.parse(next),
    reply,
    usedModel: 'heuristic-fallback',
  };
}

export async function extractOnboardingWithGemini(
  current: ClinicOperatingProfile,
  message: string,
  locale: 'ar' | 'en'
): Promise<ExtractionResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return heuristicExtractIntoProfile(current, message, locale);
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = `You are an onboarding assistant for an Egyptian clinic management platform.
Extract any clinic configuration updates from the user's message (Egyptian Arabic, Franco-Arabic, or English) and merge them into the current JSON draft profile.
NEVER invent clinical patient data. Only update clinic structure: orgName, orgType (solo|multi_branch|center), specialtyKey (dermatology|pediatrics|obgyn|internal_medicine|dental|orthopedics), branches, providers, workingHours (weekday 0=Sun..6=Sat, HH:MM 24h, bookingMode slots|queue|hybrid|waves), visitTypes (durationMin, priceEgp informational only), bookingRules, automationSettings.
Return ONLY valid JSON with shape: { "profile": <merged ClinicOperatingProfile>, "reply": "<short helpful reply in ${locale === 'ar' ? 'Egyptian Arabic' : 'English'} confirming what was saved and asking for any missing items>" }.

Current draft profile:
${JSON.stringify(current)}

User message:
${message}`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    });

    const raw = response.text?.trim() || '';
    const parsed = JSON.parse(raw) as { profile?: unknown; reply?: string };
    const validated = ClinicOperatingProfileSchema.parse(parsed.profile ?? current);
    const missing = listMissingProfileItems(validated, locale);
    const defaultReply =
      missing.length === 0
        ? locale === 'ar'
          ? 'تمام، ملف العيادة جاهز للمراجعة والتشغيل!'
          : 'All set! Your clinic profile is ready for review.'
        : locale === 'ar'
        ? `تم التحديث! لسه ناقصنا: ${missing.join('، ')}.`
        : `Updated! Still missing: ${missing.join(', ')}.`;

    return {
      updatedProfile: validated,
      reply: parsed.reply || defaultReply,
      usedModel: 'gemini-2.5-flash',
    };
  } catch {
    return heuristicExtractIntoProfile(current, message, locale);
  }
}

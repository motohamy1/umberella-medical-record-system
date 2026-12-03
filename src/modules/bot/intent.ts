import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';
import { GEMINI_STABLE_MODELS, extractJsonFromLlmText, scrubClinicalPii, withTimeout } from '@/lib/ai/safety';
import { normalizeEgyptPhone } from '@/modules/scheduling/phone';

export const BotIntentTypeSchema = z.enum([
  'book',
  'reschedule',
  'cancel',
  'faq_fee',
  'faq_address',
  'faq_hours',
  'my_turn',
  'doctor_delay',
  'doctor_cancel_day',
  'doctor_arrived',
  'emergency',
  'medical_question',
  'human_handoff',
  'greeting',
  'unknown',
]);
export type BotIntentType = z.infer<typeof BotIntentTypeSchema>;

export const ExtractedBotIntentSchema = z.object({
  intent: BotIntentTypeSchema,
  confidence: z.number().min(0).max(1).default(0.8),
  language: z.enum(['ar', 'en']).default('ar'),
  preferredWeekday: z.number().int().min(0).max(6).nullable().default(null),
  preferredPeriod: z.enum(['morning', 'afternoon', 'evening']).nullable().default(null),
  visitTypeHint: z.string().nullable().default(null),
  branchHint: z.string().nullable().default(null),
  delayMinutes: z.number().int().min(1).max(360).nullable().default(null),
  extractedPhone: z.string().nullable().default(null),
  extractedName: z.string().nullable().default(null),
  dependentName: z.string().nullable().default(null),
  dependentRelation: z.enum(['child', 'parent', 'spouse', 'other']).nullable().default(null),
  chiefComplaint: z.string().nullable().default(null),
});
export type ExtractedBotIntent = z.infer<typeof ExtractedBotIntentSchema>;

const WEEKDAY_PATTERNS: Array<{ regex: RegExp; weekday: number }> = [
  { regex: /(?:^|[\s،,])(?:ال)?سبت(?=$|[\s،,.])|\b(?:sat(?:urday)?|sabt)\b/i, weekday: 6 },
  { regex: /(?:^|[\s،,])(?:ال)?(?:أحد|احد|حد)(?=$|[\s،,.])|\b(?:sun(?:day)?|7ad|had)\b/i, weekday: 0 },
  { regex: /(?:^|[\s،,])(?:ال)?(?:إثنين|اثنين|اتنين|تنين)(?=$|[\s،,.])|\b(?:mon(?:day)?|etnen|itnen)\b/i, weekday: 1 },
  { regex: /(?:^|[\s،,])(?:ال)?(?:ثلاثاء|تلاتاء|تلات)(?=$|[\s،,.])|\b(?:tue(?:sday)?|talat)\b/i, weekday: 2 },
  { regex: /(?:^|[\s،,])(?:ال)?(?:أربعاء|اربعاء|أربع|اربع)(?=$|[\s،,.])|\b(?:wed(?:nesday)?|arba3|arbaa)\b/i, weekday: 3 },
  { regex: /(?:^|[\s،,])(?:ال)?خميس(?=$|[\s،,.])|\b(?:thu(?:rsday)?|5amis|khamis)\b/i, weekday: 4 },
  { regex: /(?:^|[\s،,])(?:ال)?(?:جمعة|جمعه)(?=$|[\s،,.])|\b(?:fri(?:day)?|gom3a|gomaa)\b/i, weekday: 5 },
];

export function heuristicExtractIntent(text: string): ExtractedBotIntent {
  const clean = text.trim();
  const hasArabic = /[\u0600-\u06FF]/.test(clean);
  const language: 'ar' | 'en' = hasArabic || /\b(3ayez|a7gez|kashf|bekam|feen|dory)\b/i.test(clean) ? 'ar' : 'en';

  const phoneMatch = clean.match(/(?:\+?20|0020|0)?[1٠-٩][\d٠-٩\s\-]{7,13}/);
  const extractedPhone = phoneMatch ? normalizeEgyptPhone(phoneMatch[0]) : null;

  let preferredWeekday: number | null = null;
  for (const w of WEEKDAY_PATTERNS) {
    if (w.regex.test(clean)) {
      preferredWeekday = w.weekday;
      break;
    }
  }

  let preferredPeriod: 'morning' | 'afternoon' | 'evening' | null = null;
  if (/بالليل|مساء|بليل|evening|night|bel.?lel/i.test(clean)) preferredPeriod = 'evening';
  else if (/الصبح|صباح|morning|el.?sob7/i.test(clean)) preferredPeriod = 'morning';
  else if (/الضهر|الظهر|عصر|afternoon/i.test(clean)) preferredPeriod = 'afternoon';

  // 1. Emergency detection (safety first)
  if (/نزيف|إغماء|اغماء|ألم شديد في الصدر|مغص شديد|طوارئ|emergency|bleeding|fainted|chest pain|can't breathe/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({ intent: 'emergency', confidence: 0.95, language, extractedPhone });
  }

  // 2. Doctor commands (delay / cancel day / arrived)
  if (/هتأخر|هتاخر|متأخر|متاخر|running late|delayed by/i.test(clean)) {
    let delayMinutes = 30;
    const minMatch = clean.match(/(\d+)\s*(?:دقيقة|دقايق|دقائق|min)/i);
    if (minMatch) delayMinutes = Number(minMatch[1]);
    else if (/نص ساعة|نصف ساعة|half an hour/i.test(clean)) delayMinutes = 30;
    else if (/ساعة|ساعه|an hour|1 hour/i.test(clean)) delayMinutes = 60;
    return ExtractedBotIntentSchema.parse({
      intent: 'doctor_delay',
      confidence: 0.95,
      language,
      delayMinutes,
    });
  }

  if (/ألغي اليوم|الغي اليوم|الغاء اليوم|إلغاء اليوم|إلغاء العيادة|cancel (?:today|the day|tuesday|session)/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({
      intent: 'doctor_cancel_day',
      confidence: 0.9,
      language,
      preferredWeekday,
    });
  }

  if (/وصلت العيادة|بدأت الكشف|i arrived|started clinic/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({ intent: 'doctor_arrived', confidence: 0.9, language });
  }

  // 3. Human handoff / complaints / medical questions (never give medical advice!)
  if (/شكوى|مشكلة|عايز أكلم|اكلم السكرتيرة|موظف|human|receptionist|complaint|talk to someone/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({ intent: 'human_handoff', confidence: 0.9, language, extractedPhone });
  }

  if (/اخد دوا|آخد دواء|جرعة|علاج لـ|أعراض|اعراض|ينفع أخد|is it safe to take|what medicine|dosage|symptom/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({ intent: 'medical_question', confidence: 0.9, language, extractedPhone });
  }

  // 4. Turn status / cancel / reschedule / FAQs / booking
  if (/دوري|دورى|قدامي كام|فاضل قد|dory|my turn|queue position|wait time/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({ intent: 'my_turn', confidence: 0.9, language, extractedPhone });
  }

  if (/ألغي|الغي|إلغاء|الغاء|cancel|alghi/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({ intent: 'cancel', confidence: 0.9, language, extractedPhone });
  }

  if (/أعدل|اعدل|أغير الميعاد|تغيير الموعد|reschedule|change appointment/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({
      intent: 'reschedule',
      confidence: 0.85,
      language,
      preferredWeekday,
      preferredPeriod,
      extractedPhone,
    });
  }

  if (/بكام|سعر|تكلفة|الكشف بكام|bekam|price|cost|fee|how much/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({ intent: 'faq_fee', confidence: 0.9, language, extractedPhone });
  }

  if (/العنوان|عنوان|فين|موقع|feen|address|location|where/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({ intent: 'faq_address', confidence: 0.9, language, extractedPhone });
  }

  if (/مواعيد|شغالين|فاتحين|امتى|hours|schedule|open/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({ intent: 'faq_hours', confidence: 0.85, language, extractedPhone });
  }

  if (/أحجز|احجز|حجز|كشف|استشارة|موعد|3ayez|a7gez|kashf|book|appointment/i.test(clean)) {
    const visitTypeHint = /استشارة|إعادة|اعادة|follow/i.test(clean)
      ? 'followup'
      : /سونار|ultrasound/i.test(clean)
      ? 'ultrasound'
      : /ليزر|laser/i.test(clean)
      ? 'laser'
      : 'consult';

    let dependentRelation: 'child' | 'parent' | 'spouse' | 'other' | null = null;
    let dependentName: string | null = null;
    if (/لابني|لابنى|لبنتي|لبنتى|لطفل|my son|my daughter|my child/i.test(clean)) {
      dependentRelation = 'child';
      const m = clean.match(/(?:لابني|لابنى|لبنتي|لبنتى)\s+([^\s،,.]+)/i);
      dependentName = m ? m[1] : (language === 'ar' ? 'الطفل' : 'Child');
    } else if (/لوالدي|لوالدى|لوالدتي|لأمي|لأبي|my father|my mother|parent/i.test(clean)) {
      dependentRelation = 'parent';
      dependentName = language === 'ar' ? 'الوالد/ة' : 'Parent';
    } else if (/لزوجتي|لزوجي|my wife|my husband|spouse/i.test(clean)) {
      dependentRelation = 'spouse';
      dependentName = language === 'ar' ? 'الزوج/ة' : 'Spouse';
    }

    return ExtractedBotIntentSchema.parse({
      intent: 'book',
      confidence: 0.9,
      language,
      preferredWeekday,
      preferredPeriod,
      visitTypeHint,
      extractedPhone,
      dependentName,
      dependentRelation,
    });
  }

  if (/^(اهلا|أهلا|أهلاً|السلام عليكم|مساء الخير|صباح الخير|ازيك|hi|hello|hey|salam)/i.test(clean)) {
    return ExtractedBotIntentSchema.parse({ intent: 'greeting', confidence: 0.9, language, extractedPhone });
  }

  return ExtractedBotIntentSchema.parse({
    intent: 'unknown',
    confidence: 0.4,
    language,
    preferredWeekday,
    preferredPeriod,
    extractedPhone,
  });
}

export async function extractBotIntent(
  text: string,
  clinicContext: { branchNames: string[]; visitTypeNames: string[] }
): Promise<ExtractedBotIntent> {
  const heuristic = heuristicExtractIntent(text);
  // High-confidence safety / doctor / explicit commands resolve instantly (<1ms)
  if (
    heuristic.intent === 'emergency' ||
    heuristic.intent === 'doctor_delay' ||
    heuristic.intent === 'doctor_cancel_day' ||
    heuristic.intent === 'doctor_arrived'
  ) {
    return heuristic;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || heuristic.confidence >= 0.85) {
    return heuristic;
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const safeMessage = scrubClinicalPii(text) || text.trim();
    const prompt = `Classify this Egyptian Arabic / Franco-Arabic / English clinic message into a structured booking intent.
NEVER provide medical advice. Only return JSON matching:
{
  "intent": "book|reschedule|cancel|faq_fee|faq_address|faq_hours|my_turn|doctor_delay|doctor_cancel_day|doctor_arrived|emergency|medical_question|human_handoff|greeting|unknown",
  "confidence": 0.0-1.0,
  "language": "ar|en",
  "preferredWeekday": 0-6 or null (0=Sun..6=Sat),
  "preferredPeriod": "morning|afternoon|evening" or null,
  "visitTypeHint": string or null,
  "branchHint": string or null,
  "delayMinutes": integer or null,
  "extractedPhone": string or null,
  "extractedName": string or null
}
Available branches: ${clinicContext.branchNames.join(', ')}
Available visit types: ${clinicContext.visitTypeNames.join(', ')}
Message: ${safeMessage}`;

    for (const model of GEMINI_STABLE_MODELS) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model,
            contents: prompt,
            config: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
          12000,
          `bot_intent:${model}`
        );
        if (!response.text) continue;
        const parsed = ExtractedBotIntentSchema.parse(extractJsonFromLlmText(response.text));
        return {
          ...parsed,
          extractedPhone: parsed.extractedPhone || heuristic.extractedPhone,
        };
      } catch {
        continue;
      }
    }
    return heuristic;
  } catch {
    return heuristic;
  }
}

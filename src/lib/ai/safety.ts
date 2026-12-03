export const GEMINI_STABLE_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'] as const;

export const AI_MAX_AUDIO_BYTES = 6 * 1024 * 1024;
export const AI_MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function getAppRefererUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return 'https://umbrella.clinic';
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label = 'ai'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`AI_TIMEOUT:${label}`)), timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export function extractJsonFromLlmText(raw: string): unknown {
  let text = (raw || '').trim();
  if (!text) {
    throw new Error('EMPTY_LLM_RESPONSE');
  }

  // Strip optional markdown code fences (```json ... ```)
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) {
    text = fenced[1].trim();
  }

  const firstObj = text.indexOf('{');
  const firstArr = text.indexOf('[');
  const start =
    firstObj === -1
      ? firstArr
      : firstArr === -1
        ? firstObj
        : Math.min(firstObj, firstArr);

  if (start > 0) {
    text = text.slice(start);
  }

  const isArr = text.startsWith('[');
  const end = text.lastIndexOf(isArr ? ']' : '}');
  if (end !== -1 && end < text.length - 1) {
    text = text.slice(0, end + 1);
  }

  return JSON.parse(text);
}

export function assertBase64PayloadWithinLimit(
  base64OrDataUri: string | undefined | null,
  maxBytes: number,
  label: string
): void {
  if (!base64OrDataUri) return;
  const commaIdx = base64OrDataUri.indexOf(',');
  const rawBase64 =
    base64OrDataUri.startsWith('data:') && commaIdx !== -1
      ? base64OrDataUri.slice(commaIdx + 1)
      : base64OrDataUri;
  const cleanLength = rawBase64.replace(/\s+/g, '').length;
  const estimatedBytes = Math.floor(cleanLength * 0.75);
  if (estimatedBytes > maxBytes) {
    throw new Error(`PAYLOAD_TOO_LARGE:${label}`);
  }
}

export interface KnownPatientIdentifiers {
  name?: string | null;
  guardianName?: string | null;
  phone?: string | null;
  mrn?: string | null;
  dateOfBirth?: string | null;
  email?: string | null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTokenBoundaryRegex(token: string): RegExp {
  const escaped = escapeRegExp(token);
  return new RegExp(
    `(?<![A-Za-z0-9_\\u0600-\\u06FF])${escaped}(?![A-Za-z0-9_\\u0600-\\u06FF])`,
    'gi'
  );
}

export function scrubClinicalPii(
  text: string | null | undefined,
  known?: KnownPatientIdentifiers
): string {
  if (!text) return '';
  let out = String(text);

  // 1. Generalize geographic / residence phrases while keeping marital/clinical context
  out = out.replace(
    /\b(?:lives?|living|resides?|residing|located)\s+(?:in|at)\s+[A-Za-z0-9\s,'-]{2,40}?(?=(?:,|\.|;|\bmarried\b|\bsingle\b|\bdivorced\b|\bwidowed\b|\bsmoker\b|\bnon-smoker\b|\bworks?\b|$))/gi,
    ''
  );
  out = out.replace(
    /(?:^|(?<=[\s،,.]))(?:يسكن|تسكن|مقيم|مقيمة|يقيم|تقيم|ساكن|ساكنة)\s+(?:في|بـ?)\s+[\u0600-\u06FF0-9\s]{2,35}?(?=(?:،|,|\.|;|متزوج|متزوجة|متجوز|متجوزة|أعزب|عزباء|يعمل|تعمل|$))/g,
    ''
  );

  // 2. Generalize spouse / partner names while keeping marital status
  out = out.replace(
    /\bmarried\s+(?:to|from)\s+[A-Za-z]+(?:\s+[A-Za-z]+){0,2}\b/gi,
    'married'
  );
  out = out.replace(
    /\b(?:wife|husband|spouse|partner)\s+(?:is\s+|named\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\b/g,
    'spouse'
  );
  out = out.replace(
    /(?:متزوجة|متزوج|متجوزة|متجوز)\s+من\s+[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+){0,2}/g,
    (m) => (m.startsWith('متزوجة') || m.startsWith('متجوزة') ? 'متزوجة' : 'متزوج')
  );
  out = out.replace(
    /(?:زوجته|زوجها|زوجة|زوج)\s+[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+){0,2}/g,
    'شريك الحياة'
  );

  // 3. Redact Egyptian 14-digit National IDs, emails, MRNs, and phone numbers
  out = out.replace(/(?<![\d/])[23]\d{13}(?![\d/])/g, '[REDACTED_ID]');
  out = out.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]');
  out = out.replace(/\bMRN-[A-Z0-9-]+\b/gi, '[REDACTED_MRN]');
  out = out.replace(
    /(?<![A-Za-z0-9/])(?:\+?20|0020|0)?1[0125]\d{8}(?![A-Za-z0-9/])/g,
    '[REDACTED_PHONE]'
  );
  out = out.replace(/(?<![\d/.])\+?(?:\d[\s\-()]?){9,14}\d(?![\d/.])/g, '[REDACTED_PHONE]');

  // 4. Scrub exact known patient/guardian identifiers
  if (known) {
    const exactValues = [
      known.mrn,
      known.phone,
      known.email,
      known.dateOfBirth,
      known.name,
      known.guardianName,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length >= 3)
      .map((v) => v.trim());

    for (const val of exactValues) {
      out = out.replace(buildTokenBoundaryRegex(val), '');
    }

    const nameTokens = [known.name, known.guardianName]
      .filter((v): v is string => typeof v === 'string')
      .flatMap((v) => v.trim().split(/\s+/))
      .map((t) => t.trim())
      .filter((t) => t.length >= 3);

    for (const token of nameTokens) {
      out = out.replace(buildTokenBoundaryRegex(token), '');
    }
  }

  // 5. Clean up punctuation and whitespace left after scrubbing
  return out
    .replace(/\s+,/g, ',')
    .replace(/,\s*,+/g, ',')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .trim();
}

export function buildDeidentifiedPatientHeader(patient: {
  age: number;
  sex: string;
  primaryConcern?: string | null;
  socialHistory?: string | null;
  carePlan?: string | null;
  name?: string | null;
  guardianName?: string | null;
  phone?: string | null;
  mrn?: string | null;
  dateOfBirth?: string | null;
}): {
  demographicLabel: string;
  known: KnownPatientIdentifiers;
  primaryConcern: string;
  socialHistory: string;
  carePlan: string;
} {
  const rawSex = (patient.sex || '').trim().toLowerCase();
  const sexPrefix =
    rawSex === 'male' || rawSex === 'm' || rawSex === 'ذكر'
      ? 'Male patient'
      : rawSex === 'female' || rawSex === 'f' || rawSex === 'أنثى' || rawSex === 'انثى'
        ? 'Female patient'
        : 'Patient';
  const safeAge = Number.isFinite(patient.age) && patient.age >= 0 ? Math.round(patient.age) : null;
  const demographicLabel =
    safeAge !== null ? `${sexPrefix}, aged ${safeAge} years` : `${sexPrefix}, adult`;

  const known: KnownPatientIdentifiers = {
    name: patient.name,
    guardianName: patient.guardianName,
    phone: patient.phone,
    mrn: patient.mrn,
    dateOfBirth: patient.dateOfBirth,
  };

  return {
    demographicLabel,
    known,
    primaryConcern:
      scrubClinicalPii(patient.primaryConcern, known) || 'Comprehensive clinical surveillance',
    socialHistory:
      scrubClinicalPii(patient.socialHistory, known) || 'No lifestyle risk factors documented',
    carePlan: scrubClinicalPii(patient.carePlan, known) || 'Standard care pathway',
  };
}

import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';

export const StructuredEhrDraftSchema = z.object({
  transcript: z.string().default(''),
  visit: z
    .object({
      title: z.string().min(1),
      reason: z.string().default(''),
      notes: z.string().default(''),
      carePlan: z.string().default(''),
    })
    .nullable()
    .default(null),
  vitals: z
    .array(
      z.object({
        metric: z.enum(['pulse', 'pressure', 'oxygen', 'temp', 'glucose', 'weight']),
        value: z.string().min(1),
        unit: z.string().default(''),
      })
    )
    .default([]),
  medications: z
    .array(
      z.object({
        name: z.string().min(1),
        strength: z.string().default(''),
        dosesPerDay: z.number().int().min(1).max(12).default(1),
        instructions: z.string().default(''),
      })
    )
    .default([]),
  labs: z
    .array(
      z.object({
        testName: z.string().min(1),
        value: z.string().min(1),
        unit: z.string().default(''),
        status: z.enum(['normal', 'borderline', 'abnormal', 'critical']).default('normal'),
      })
    )
    .default([]),
  imaging: z
    .array(
      z.object({
        modality: z.string().default('Ultrasound'),
        title: z.string().min(1),
        reportText: z.string().default(''),
      })
    )
    .default([]),
  allergies: z
    .array(
      z.object({
        substance: z.string().min(1),
        reaction: z.string().default('Reported reaction'),
        severity: z.enum(['mild', 'moderate', 'severe', 'critical']).default('moderate'),
      })
    )
    .default([]),
});

export type StructuredEhrDraft = z.infer<typeof StructuredEhrDraftSchema>;

export function heuristicExtractEhrFromText(text: string): StructuredEhrDraft {
  const clean = text.trim();
  const vitals: StructuredEhrDraft['vitals'] = [];
  const medications: StructuredEhrDraft['medications'] = [];
  const labs: StructuredEhrDraft['labs'] = [];
  const allergies: StructuredEhrDraft['allergies'] = [];

  const bpMatch = clean.match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
  if (bpMatch) {
    vitals.push({ metric: 'pressure', value: `${bpMatch[1]}/${bpMatch[2]}`, unit: 'mmHg' });
  }
  const tempMatch = clean.match(/(?:حرارة|سخونية|temp(?:erature)?)\D*(\d{2}(?:\.\d)?)/i);
  if (tempMatch) {
    vitals.push({ metric: 'temp', value: tempMatch[1], unit: '°C' });
  }
  const pulseMatch = clean.match(/(?:نبض|pulse|hr)\D*(\d{2,3})/i);
  if (pulseMatch) {
    vitals.push({ metric: 'pulse', value: pulseMatch[1], unit: 'bpm' });
  }
  const glucoseMatch = clean.match(/(?:سكر|glucose)\D*(\d{2,3})/i);
  if (glucoseMatch) {
    labs.push({ testName: 'Blood Glucose', value: glucoseMatch[1], unit: 'mg/dL', status: Number(glucoseMatch[1]) > 140 ? 'abnormal' : 'normal' });
  }

  const allergyMatch = clean.match(/(?:حساسية\s+من|allergic to|allergy)\s+([^\s،,.]+(?:\s+[^\s،,.]+)?)/i);
  if (allergyMatch) {
    allergies.push({ substance: allergyMatch[1], reaction: 'Reported by doctor', severity: 'moderate' });
  }

  const medMatch = clean.match(/(?:دواء|علاج|اكتب|prescribe|rx)\s+([^\n،,.]+)/i);
  if (medMatch) {
    medications.push({ name: medMatch[1].trim(), strength: '', dosesPerDay: 2, instructions: 'After meals' });
  }

  return StructuredEhrDraftSchema.parse({
    transcript: clean,
    visit: clean
      ? {
          title: 'Clinical Dictation Visit',
          reason: clean.slice(0, 120),
          notes: clean,
          carePlan: '',
        }
      : null,
    vitals,
    medications,
    labs,
    imaging: [],
    allergies,
  });
}

export async function extractStructuredEhrFromVoice(params: {
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
  locale?: 'ar' | 'en';
}): Promise<StructuredEhrDraft> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return heuristicExtractEhrFromText(params.text || 'Clinical voice dictation');
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const instruction = `You are a clinical medical scribe for an Egyptian physician.
Listen to the doctor's Egyptian Arabic or English voice note (or read their text) and organize every clinical fact strictly into the JSON schema below without inventing anything not stated.
Return ONLY valid JSON:
{
  "transcript": "full transcription of what was said",
  "visit": { "title": "...", "reason": "...", "notes": "...", "carePlan": "..." } | null,
  "vitals": [{ "metric": "pulse|pressure|oxygen|temp|glucose|weight", "value": "...", "unit": "..." }],
  "medications": [{ "name": "...", "strength": "...", "dosesPerDay": 1, "instructions": "..." }],
  "labs": [{ "testName": "...", "value": "...", "unit": "...", "status": "normal|borderline|abnormal|critical" }],
  "imaging": [{ "modality": "...", "title": "...", "reportText": "..." }],
  "allergies": [{ "substance": "...", "reaction": "...", "severity": "mild|moderate|severe|critical" }]
}`;

    const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
    if (params.audioBase64) {
      parts.push({
        inlineData: {
          data: params.audioBase64,
          mimeType: params.audioMimeType || 'audio/webm',
        },
      });
    }
    if (params.text?.trim()) {
      parts.push({ text: params.text.trim() });
    } else if (params.audioBase64) {
      parts.push({ text: 'Transcribe and structure this doctor dictation into the EHR JSON schema.' });
    }

    const res = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: instruction,
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    });

    return StructuredEhrDraftSchema.parse(JSON.parse(res.text?.trim() || '{}'));
  } catch {
    return heuristicExtractEhrFromText(params.text || 'Clinical voice dictation');
  }
}

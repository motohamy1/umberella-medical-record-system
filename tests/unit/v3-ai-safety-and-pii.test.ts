import { describe, it, expect } from 'vitest';
import {
  AI_MAX_AUDIO_BYTES,
  assertBase64PayloadWithinLimit,
  buildDeidentifiedPatientHeader,
  extractJsonFromLlmText,
  scrubClinicalPii,
  withTimeout,
} from '@/lib/ai/safety';

describe('Pillar 4 AI Safety & Clinical De-Identification', () => {
  it('generalizes English patient social context and removes names, city, and spouse name', () => {
    const header = buildDeidentifiedPatientHeader({
      name: 'Mohamed Ahmed',
      age: 30,
      sex: 'Male',
      mrn: 'MRN-2026-0042',
      dateOfBirth: '1996-05-12',
      socialHistory: 'mohamed ahmed 30 years old live in mansoura married from mariam ahmed, non-smoker',
      primaryConcern: 'Follow-up hypertension review for Mohamed Ahmed',
    });

    expect(header.demographicLabel).toBe('Male patient, aged 30 years');
    expect(header.socialHistory.toLowerCase()).toContain('married');
    expect(header.socialHistory.toLowerCase()).toContain('non-smoker');
    expect(header.socialHistory.toLowerCase()).not.toContain('mohamed');
    expect(header.socialHistory.toLowerCase()).not.toContain('ahmed');
    expect(header.socialHistory.toLowerCase()).not.toContain('mansoura');
    expect(header.socialHistory.toLowerCase()).not.toContain('mariam');
    expect(header.primaryConcern.toLowerCase()).not.toContain('mohamed');
  });

  it('generalizes Arabic patient text while preserving marital status and removing names/cities/phones', () => {
    const scrubbed = scrubClinicalPii(
      'محمد أحمد يسكن في المنصورة متزوج من مريم أحمد 01012345678 ويعاني من ضغط مرتفع',
      { name: 'محمد أحمد' }
    );

    expect(scrubbed).toContain('متزوج');
    expect(scrubbed).toContain('يعاني من ضغط مرتفع');
    expect(scrubbed).not.toContain('محمد');
    expect(scrubbed).not.toContain('المنصورة');
    expect(scrubbed).not.toContain('مريم');
    expect(scrubbed).not.toContain('01012345678');
  });

  it('preserves clinical numbers like blood pressure, HbA1c, and doses while scrubbing PII', () => {
    const note =
      'BP 120/80 mmHg, HbA1c 6.4%, Metformin 500 mg BID. Contact 01234567890 or test@example.com, MRN-2026-0001, NID 29605121234567.';
    const scrubbed = scrubClinicalPii(note);

    expect(scrubbed).toContain('120/80 mmHg');
    expect(scrubbed).toContain('6.4%');
    expect(scrubbed).toContain('500 mg BID');
    expect(scrubbed).toContain('[REDACTED_PHONE]');
    expect(scrubbed).toContain('[REDACTED_EMAIL]');
    expect(scrubbed).toContain('[REDACTED_MRN]');
    expect(scrubbed).toContain('[REDACTED_ID]');
    expect(scrubbed).not.toContain('01234567890');
    expect(scrubbed).not.toContain('test@example.com');
    expect(scrubbed).not.toContain('29605121234567');
  });

  it('extracts JSON cleanly from raw, fenced, or prose-wrapped LLM responses', () => {
    expect(extractJsonFromLlmText('{"ok":true,"count":2}')).toEqual({ ok: true, count: 2 });
    expect(
      extractJsonFromLlmText('```json\n{"cards":[{"id":"c1"}]}\n```')
    ).toEqual({ cards: [{ id: 'c1' }] });
    expect(
      extractJsonFromLlmText('Here is the JSON:\n{"intent":"book","confidence":0.9}\nThank you.')
    ).toEqual({ intent: 'book', confidence: 0.9 });
  });

  it('enforces base64 payload size caps and timeout guards', async () => {
    expect(() =>
      assertBase64PayloadWithinLimit('data:audio/webm;base64,AAAA', AI_MAX_AUDIO_BYTES, 'audio')
    ).not.toThrow();

    const oversized = 'A'.repeat(9 * 1024 * 1024);
    expect(() =>
      assertBase64PayloadWithinLimit(oversized, AI_MAX_AUDIO_BYTES, 'audio')
    ).toThrow('PAYLOAD_TOO_LARGE:audio');

    await expect(withTimeout(Promise.resolve('fast'), 500, 'test')).resolves.toBe('fast');
    await expect(
      withTimeout(new Promise(() => {}), 20, 'hung_call')
    ).rejects.toThrow('AI_TIMEOUT:hung_call');
  });
});

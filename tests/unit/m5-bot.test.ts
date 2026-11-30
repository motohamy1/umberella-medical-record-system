import { describe, it, expect } from 'vitest';
import { telegramAdapter } from '@/modules/channels/telegram';
import { heuristicExtractIntent } from '@/modules/bot/intent';
import { en, ar } from '@/i18n';

describe('M5 TelegramAdapter: webhook verification & normalization', () => {
  it('verifies Telegram secret token strictly', () => {
    const validHeaders = new Headers({ 'x-telegram-bot-api-secret-token': 'my-secret-123' });
    const badHeaders = new Headers({ 'x-telegram-bot-api-secret-token': 'wrong-secret' });
    expect(telegramAdapter.verifyWebhook(validHeaders, '{}', 'my-secret-123')).toBe(true);
    expect(telegramAdapter.verifyWebhook(badHeaders, '{}', 'my-secret-123')).toBe(false);
    expect(telegramAdapter.verifyWebhook(validHeaders, '{}', '')).toBe(false);
  });

  it('normalizes both text messages and inline callback button taps', () => {
    const textMsg = telegramAdapter.receive({
      message: {
        message_id: 42,
        date: 1764400000,
        text: 'عايز أحجز كشف يوم الحد بالليل',
        chat: { id: 987654 },
        from: { id: 987654, first_name: 'أحمد', last_name: 'علي' },
      },
    });
    expect(textMsg?.channel).toBe('telegram');
    expect(textMsg?.externalChatId).toBe('987654');
    expect(textMsg?.senderName).toBe('أحمد علي');
    expect(textMsg?.callbackData).toBeNull();

    const cbMsg = telegramAdapter.receive({
      callback_query: {
        id: 'cq-1',
        data: 'slot:0',
        from: { id: 987654, first_name: 'أحمد' },
        message: { message_id: 43, chat: { id: 987654 } },
      },
    });
    expect(cbMsg?.callbackData).toBe('slot:0');
    expect(cbMsg?.callbackQueryId).toBe('cq-1');
  });
});

describe('M5 Bot Intent Extraction: Egyptian Arabic, Franco-Arabic, English & Safety', () => {
  it('parses Scenario #3: "عايز أحجز كشف يوم الحد بالليل"', () => {
    const res = heuristicExtractIntent('عايز أحجز كشف يوم الحد بالليل');
    expect(res.intent).toBe('book');
    expect(res.preferredWeekday).toBe(0);
    expect(res.preferredPeriod).toBe('evening');
    expect(res.language).toBe('ar');
  });

  it('parses Franco-Arabic booking & fee questions', () => {
    expect(heuristicExtractIntent('3ayez a7gez kashf yom el sabt').intent).toBe('book');
    expect(heuristicExtractIntent('bekam el kashf?').intent).toBe('faq_fee');
    expect(heuristicExtractIntent('dory emta?').intent).toBe('my_turn');
  });

  it('parses Scenario #5: doctor delay command "هتأخر 40 دقيقة"', () => {
    const res = heuristicExtractIntent('هتأخر 40 دقيقة');
    expect(res.intent).toBe('doctor_delay');
    expect(res.delayMinutes).toBe(40);
  });

  it('detects emergencies and medical questions for immediate human handoff', () => {
    expect(heuristicExtractIntent('عندي نزيف شديد أعمل إيه؟').intent).toBe('emergency');
    expect(heuristicExtractIntent('ينفع أخد دوا ضغط مع ده؟').intent).toBe('medical_question');
    expect(heuristicExtractIntent('عايز أكلم السكرتيرة').intent).toBe('human_handoff');
  });
});

describe('M5 i18n parity', () => {
  it('has identical inbox keys in en and ar', () => {
    expect(Object.keys(en.inbox).sort()).toEqual(Object.keys(ar.inbox).sort());
  });
});

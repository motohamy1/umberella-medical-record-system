import crypto from 'node:crypto';
import { describe, it, expect, beforeEach } from 'vitest';
import { whatsappAdapter } from '@/modules/channels/whatsapp';
import { encryptSecret, decryptSecret } from '@/lib/crypto';
import { checkRateLimit, resetMemoryRateLimits } from '@/lib/rateLimit';
import { sanitizeLogMeta } from '@/lib/logger';

describe('M8 WhatsApp Cloud API Adapter', () => {
  it('verifies Meta X-Hub-Signature-256 HMAC strictly', () => {
    const body = JSON.stringify({ object: 'whatsapp_business_account' });
    const appSecret = 'meta-test-secret-12345';
    const sig = crypto.createHmac('sha256', appSecret).update(body).digest('hex');

    const goodHeaders = new Headers({ 'x-hub-signature-256': `sha256=${sig}` });
    const badHeaders = new Headers({ 'x-hub-signature-256': 'sha256=deadbeef' });

    expect(whatsappAdapter.verifyWebhook(goodHeaders, body, appSecret)).toBe(true);
    expect(whatsappAdapter.verifyWebhook(badHeaders, body, appSecret)).toBe(false);
    expect(whatsappAdapter.verifyWebhook(new Headers(), body, appSecret)).toBe(false);
  });

  it('verifies Meta GET challenge handshake', () => {
    const valid = new URLSearchParams({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'verify-me-99',
      'hub.challenge': 'challenge-abc',
    });
    const invalid = new URLSearchParams({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'wrong',
      'hub.challenge': 'challenge-abc',
    });
    expect(whatsappAdapter.verifyChallenge(valid, 'verify-me-99')).toBe('challenge-abc');
    expect(whatsappAdapter.verifyChallenge(invalid, 'verify-me-99')).toBeNull();
  });

  it('normalizes both text and interactive button reply webhooks', () => {
    const textMsg = whatsappAdapter.receive({
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ profile: { name: 'سارة علي' }, wa_id: '201001234567' }],
                messages: [
                  {
                    id: 'wamid.1',
                    from: '201001234567',
                    timestamp: '1764400000',
                    type: 'text',
                    text: { body: 'عايز أحجز كشف' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(textMsg?.channel).toBe('whatsapp');
    expect(textMsg?.senderPhone).toBe('+201001234567');
    expect(textMsg?.senderName).toBe('سارة علي');
    expect(textMsg?.text).toBe('عايز أحجز كشف');

    const btnMsg = whatsappAdapter.receive({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: 'wamid.2',
                    from: '201001234567',
                    timestamp: '1764400005',
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: { id: 'slot:1', title: '6:00 PM' },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(btnMsg?.callbackData).toBe('slot:1');
  });
});

describe('M8 Hardening: AES-256-GCM encryption, rate limiting & log redaction', () => {
  beforeEach(() => resetMemoryRateLimits());

  it('encrypts and decrypts channel credentials cleanly and rejects wrong keys', () => {
    const key = 'super-secret-encryption-key-2026';
    const raw = '123456:ABC-DEF-bot-token';
    const enc = encryptSecret(raw, key);
    expect(enc).not.toBe(raw);
    expect(enc.startsWith('enc:v1:')).toBe(true);
    expect(decryptSecret(enc, key)).toBe(raw);
    expect(() => decryptSecret(enc, 'different-wrong-key-1234567890')).toThrow();
  });

  it('enforces sliding-window rate limits with Retry-After', async () => {
    const now = 1_764_500_000_000;
    const r1 = await checkRateLimit({ key: 'test-ip', limit: 2, windowSec: 60, nowMs: now });
    const r2 = await checkRateLimit({ key: 'test-ip', limit: 2, windowSec: 60, nowMs: now + 1000 });
    const r3 = await checkRateLimit({ key: 'test-ip', limit: 2, windowSec: 60, nowMs: now + 2000 });
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSec).toBeGreaterThan(0);
  });

  it('redacts sensitive token/secret keys from structured logs', () => {
    const clean = sanitizeLogMeta({
      accountId: 'ch-1',
      botToken: '12345:secret',
      webhookSecret: 'abc',
      status: 'ok',
    });
    expect(clean.accountId).toBe('ch-1');
    expect(clean.botToken).toBe('[REDACTED]');
    expect(clean.webhookSecret).toBe('[REDACTED]');
  });
});

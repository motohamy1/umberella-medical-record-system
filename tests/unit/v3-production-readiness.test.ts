import { describe, it, expect } from 'vitest';
import { validateProductionEnv } from '@/lib/env';
import { encryptSecret, decryptSecret } from '@/lib/crypto';
import { generateSignedMediaUrl, verifySignedMediaToken } from '@/lib/signedAccess';
import { sanitizeLogMeta } from '@/lib/logger';

describe('Pillar 5 Production Readiness & Secrets Hygiene', () => {
  it('validates required production secrets and surfaces optional warnings cleanly', () => {
    const empty = validateProductionEnv({});
    expect(empty.ready).toBe(false);
    expect(empty.missing).toEqual([
      'DATABASE_URL',
      'NEON_AUTH_BASE_URL',
      'NEON_AUTH_COOKIE_SECRET',
      'CHANNEL_ENCRYPTION_KEY',
      'SIGNED_MEDIA_SECRET',
      'CRON_SECRET',
    ]);

    const configured = validateProductionEnv({
      DATABASE_URL: 'postgresql://user:pass@host/db?sslmode=require',
      NEON_AUTH_BASE_URL: 'https://auth.example.com',
      NEON_AUTH_COOKIE_SECRET: 'a'.repeat(32),
      CHANNEL_ENCRYPTION_KEY: 'b'.repeat(24),
      SIGNED_MEDIA_SECRET: 'c'.repeat(24),
      CRON_SECRET: 'd'.repeat(24),
    });
    expect(configured.ready).toBe(true);
    expect(configured.missing).toEqual([]);
    expect(configured.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it('fails closed in production when CHANNEL_ENCRYPTION_KEY is missing or too short', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevKey = process.env.CHANNEL_ENCRYPTION_KEY;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      delete process.env.CHANNEL_ENCRYPTION_KEY;
      expect(() => encryptSecret('secret-wa-token')).toThrow(/CHANNEL_ENCRYPTION_KEY/);
      expect(() => encryptSecret('secret-wa-token', 'short-key')).toThrow(/CHANNEL_ENCRYPTION_KEY/);

      const key = 'strong-production-channel-key-32bytes!';
      const encrypted = encryptSecret('secret-wa-token', key);
      expect(encrypted.startsWith('enc:v1:')).toBe(true);
      expect(decryptSecret(encrypted, key)).toBe('secret-wa-token');
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      if (prevKey === undefined) delete process.env.CHANNEL_ENCRYPTION_KEY;
      else process.env.CHANNEL_ENCRYPTION_KEY = prevKey;
    }
  });

  it('verifies signed media URLs in constant time and rejects tampered or expired tokens', () => {
    const signedUrl = generateSignedMediaUrl('/imaging/echo.png', 120);
    const parsed = new URL(signedUrl, 'https://umbrella.clinic');
    const cleanPath = parsed.searchParams.get('path')!;
    const exp = Number(parsed.searchParams.get('exp'));
    const sig = parsed.searchParams.get('sig')!;

    expect(verifySignedMediaToken(cleanPath, exp, sig)).toBe(true);
    expect(verifySignedMediaToken(cleanPath, exp, '0'.repeat(sig.length))).toBe(false);
    expect(verifySignedMediaToken(cleanPath, Date.now() - 1000, sig)).toBe(false);
  });

  it('recursively redacts secret keys, database URLs, and Bearer tokens from structured logs', () => {
    const sanitized = sanitizeLogMeta({
      event: 'sync_error',
      nested: {
        authorization: 'Bearer secret-jwt',
        cookie: 'session=abc',
        note: 'Failed connecting to postgresql://admin:supersecret@db.neon.tech/neondb?sslmode=require',
      },
      errMsg: 'Upstream rejected Bearer top-secret-token-123',
    });

    expect((sanitized.nested as Record<string, unknown>).authorization).toBe('[REDACTED]');
    expect((sanitized.nested as Record<string, unknown>).cookie).toBe('[REDACTED]');
    expect((sanitized.nested as Record<string, unknown>).note).not.toContain('supersecret');
    expect((sanitized.nested as Record<string, unknown>).note).toContain(
      'postgresql://[REDACTED_CREDENTIALS]'
    );
    expect(sanitized.errMsg).not.toContain('top-secret-token-123');
    expect(sanitized.errMsg).toContain('Bearer [REDACTED]');
  });
});

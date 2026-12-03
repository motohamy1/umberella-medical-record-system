export interface EnvValidationResult {
  ready: boolean;
  missing: string[];
  warnings: string[];
}

export function validateProductionEnv(
  env: Record<string, string | undefined> = process.env
): EnvValidationResult {
  const missing: string[] = [];
  const warnings: string[] = [];

  const dbUrl = env.DATABASE_URL?.trim() || '';
  if (!dbUrl || (!dbUrl.startsWith('postgres://') && !dbUrl.startsWith('postgresql://'))) {
    missing.push('DATABASE_URL');
  }

  const authBaseUrl = env.NEON_AUTH_BASE_URL?.trim() || '';
  if (
    !authBaseUrl ||
    (!authBaseUrl.startsWith('https://') && !authBaseUrl.startsWith('http://'))
  ) {
    missing.push('NEON_AUTH_BASE_URL');
  }

  const authCookieSecret = env.NEON_AUTH_COOKIE_SECRET?.trim() || '';
  if (authCookieSecret.length < 32) {
    missing.push('NEON_AUTH_COOKIE_SECRET');
  }

  const channelKey = env.CHANNEL_ENCRYPTION_KEY?.trim() || '';
  if (channelKey.length < 16) {
    missing.push('CHANNEL_ENCRYPTION_KEY');
  }

  const signedMediaSecret = env.SIGNED_MEDIA_SECRET?.trim() || '';
  if (signedMediaSecret.length < 16) {
    missing.push('SIGNED_MEDIA_SECRET');
  }

  const cronSecret = env.CRON_SECRET?.trim() || '';
  if (cronSecret.length < 16) {
    missing.push('CRON_SECRET');
  }

  const appUrl = env.NEXT_PUBLIC_APP_URL?.trim() || '';
  if (!appUrl || appUrl.includes('localhost')) {
    warnings.push('NEXT_PUBLIC_APP_URL is missing or points to localhost.');
  }

  if (!env.UPSTASH_REDIS_REST_URL?.trim() || !env.UPSTASH_REDIS_REST_TOKEN?.trim()) {
    warnings.push(
      'UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN missing; rate limiter falls back to per-instance memory.'
    );
  }

  if (!env.GEMINI_API_KEY?.trim()) {
    warnings.push('GEMINI_API_KEY missing; AI Copilot and Vision OCR will run in heuristic fallback mode.');
  }

  if (!env.META_APP_SECRET?.trim()) {
    warnings.push('META_APP_SECRET missing; WhatsApp webhook falls back to per-account webhook_secret.');
  }

  return {
    ready: missing.length === 0,
    missing,
    warnings,
  };
}

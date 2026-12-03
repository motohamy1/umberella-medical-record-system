import { connection, NextResponse } from 'next/server';
import { getDb, withDbRetry } from '@/data/db';
import { validateProductionEnv } from '@/lib/env';

const HEALTH_TIMEOUT_MS = 4000;

export async function GET() {
  await connection();
  const checkedAt = new Date().toISOString();
  const envCheck = validateProductionEnv();
  const envMeta = {
    envReady: envCheck.ready,
    missingEnvCount: envCheck.missing.length,
  };
  const db = getDb();

  if (!db) {
    return NextResponse.json(
      { status: 'degraded', db: 'unconfigured', ...envMeta, checkedAt },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const startedAt = Date.now();
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      withDbRetry(() => db`SELECT 1 AS ok`, { maxAttempts: 2, baseDelayMs: 100 }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('ETIMEDOUT')), HEALTH_TIMEOUT_MS);
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });

    const latencyMs = Date.now() - startedAt;
    return NextResponse.json(
      { status: 'ok', db: 'connected', latencyMs, ...envMeta, checkedAt },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { status: 'degraded', db: 'unreachable', ...envMeta, checkedAt },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

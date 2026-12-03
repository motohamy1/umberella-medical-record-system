const TRANSIENT_SQL_CODES = new Set([
  '08000',
  '08001',
  '08003',
  '08004',
  '08006',
  '40001',
  '53300',
  '57P01',
  '57P02',
  '57P03',
]);

const NON_RETRYABLE_SQL_CODES = new Set([
  '23505',
  '23P01',
  '23503',
  '22P02',
  '42601',
  '42703',
]);

const AUTH_MESSAGE_RE = /UNAUTHORIZED|FORBIDDEN|NO_ORG_ACCESS/i;

const TRANSIENT_MESSAGE_RE =
  /ECONNRESET|ETIMEDOUT|EPIPE|EAI_AGAIN|ENOTFOUND|fetch failed|socket hang up|Connection terminated unexpectedly|Control plane request failed|Compute time quota|temporarily unavailable/i;

function extractSqlCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const obj = err as { code?: unknown; cause?: { code?: unknown } };
  if (typeof obj.code === 'string') return obj.code;
  if (obj.cause && typeof obj.cause.code === 'string') return obj.cause.code;
  return null;
}

function extractMessage(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) {
    const causeMsg = err.cause instanceof Error ? ` ${err.cause.message}` : '';
    return `${err.message}${causeMsg}`;
  }
  if (err && typeof err === 'object') {
    const obj = err as { message?: unknown; code?: unknown };
    return `${typeof obj.code === 'string' ? obj.code : ''} ${typeof obj.message === 'string' ? obj.message : ''}`.trim();
  }
  return '';
}

export function isTransientDbError(err: unknown): boolean {
  if (!err) return false;
  const code = extractSqlCode(err);
  if (code && NON_RETRYABLE_SQL_CODES.has(code)) return false;

  const message = extractMessage(err);
  if (AUTH_MESSAGE_RE.test(message)) return false;

  if (code && TRANSIENT_SQL_CODES.has(code)) return true;
  if (code && TRANSIENT_MESSAGE_RE.test(code)) return true;
  return TRANSIENT_MESSAGE_RE.test(message);
}

export async function withDbRetry<T>(
  fn: () => Promise<T>,
  opts?: {
    maxAttempts?: number;
    baseDelayMs?: number;
    sleep?: (ms: number) => Promise<void>;
  }
): Promise<T> {
  const maxAttempts = Math.max(1, opts?.maxAttempts ?? 3);
  const baseDelayMs = Math.max(0, opts?.baseDelayMs ?? 150);
  const sleep =
    opts?.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isTransientDbError(err)) {
        throw err;
      }
      const delayMs = Math.round(baseDelayMs * Math.pow(2, attempt - 1));
      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }
  throw lastError;
}

type LogLevel = 'info' | 'warn' | 'error';

const REDACT_KEYS = /token|secret|password|authorization|key|cookie|credential/i;
const DB_URL_RE = /\bpostgres(?:ql)?:\/\/[^\s"'`]+/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;

function sanitizeString(value: string): string {
  return value
    .replace(DB_URL_RE, 'postgresql://[REDACTED_CREDENTIALS]')
    .replace(BEARER_RE, 'Bearer [REDACTED]');
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > 5) return '[TRUNCATED]';
  if (typeof value === 'string') return sanitizeString(value);
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = REDACT_KEYS.test(k) ? '[REDACTED]' : sanitizeValue(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function sanitizeLogMeta(meta?: Record<string, unknown>): Record<string, unknown> {
  if (!meta) return {};
  return sanitizeValue(meta, 0) as Record<string, unknown>;
}

function emit(level: LogLevel, event: string, meta?: Record<string, unknown>) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...sanitizeLogMeta(meta),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (event: string, meta?: Record<string, unknown>) => emit('info', event, meta),
  warn: (event: string, meta?: Record<string, unknown>) => emit('warn', event, meta),
  error: (event: string, meta?: Record<string, unknown>) => emit('error', event, meta),
  captureException: (event: string, err: unknown, meta?: Record<string, unknown>) => {
    const errorName = err instanceof Error ? err.name : 'UnknownError';
    const errorMessage = err instanceof Error ? err.message : String(err);
    emit('error', event, {
      errorName,
      errorMessage,
      ...meta,
    });
  },
};

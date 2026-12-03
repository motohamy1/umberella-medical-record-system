import crypto from 'node:crypto';
import { requireDb } from '@/data/db';
import { decryptSecret } from '@/lib/crypto';
import { logger } from '@/lib/logger';
import { withDbRetry } from '@/lib/resilience/dbRetry';
import { telegramAdapter } from './telegram';
import { whatsappAdapter } from './whatsapp';
import type { QuickReplyButton } from './types';

export type DeliveryProgressStatus = 'sent' | 'delivered' | 'read' | 'failed';

export interface WhatsAppDeliveryStatus {
  externalMessageId: string;
  status: DeliveryProgressStatus;
  recipientId?: string;
  errorDetail?: string;
  timestamp?: string;
}

export interface ChannelOutboxPayload {
  text: string;
  buttons?: QuickReplyButton[];
  templateName?: string;
  templateParams?: Record<string, string>;
  lang?: 'ar' | 'en';
}

type Row = Record<string, unknown>;

interface SqlRunner {
  query: (text: string, params?: unknown[]) => Promise<Row[]>;
}

function runner(): SqlRunner {
  const base = requireDb() as unknown as SqlRunner;
  return {
    query: (text, params) => withDbRetry(() => base.query(text, params)),
  };
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

const BACKOFF_SCHEDULE_MS = [60_000, 300_000, 900_000, 3_600_000];

export function computeNextOutboxDelayMs(attempt: number): number {
  const idx = Math.max(0, Math.min(BACKOFF_SCHEDULE_MS.length - 1, Math.floor(attempt) - 1));
  return BACKOFF_SCHEDULE_MS[idx];
}

const RETRYABLE_CHANNEL_RE =
  /HTTP\s+(429|5\d{2})|429|fetch failed|ECONNRESET|ETIMEDOUT|EPIPE|EAI_AGAIN|ENOTFOUND|socket hang up|temporarily unavailable|rate limit|timeout/i;

const PERMANENT_CHANNEL_RE =
  /HTTP\s+(400|401|403|404)|Invalid .* credentials|No active .* channel account/i;

export function isRetryableChannelError(error?: string | null): boolean {
  if (!error) return false;
  if (PERMANENT_CHANNEL_RE.test(error)) return false;
  return RETRYABLE_CHANNEL_RE.test(error);
}

const STATUS_RANK: Record<string, number> = {
  queued: 0,
  skipped: 0,
  sent: 1,
  delivered: 2,
  read: 3,
};

export function shouldUpgradeDeliveryStatus(
  current: string | null | undefined,
  incoming: DeliveryProgressStatus
): boolean {
  if (incoming === 'failed') {
    return current !== 'delivered' && current !== 'read';
  }
  const currentRank = current ? (STATUS_RANK[current] ?? -1) : -1;
  const incomingRank = STATUS_RANK[incoming] ?? -1;
  return incomingRank > currentRank;
}

export async function enqueueChannelOutbox(input: {
  orgId: string;
  notificationLogId?: string | null;
  channel: 'whatsapp' | 'telegram';
  recipient: string;
  payload: ChannelOutboxPayload;
  reason: string;
  lastError?: string | null;
  delayMs?: number;
  maxAttempts?: number;
}): Promise<string> {
  const db = runner();
  const id = makeId('out');
  const delayMs = Math.max(0, input.delayMs ?? computeNextOutboxDelayMs(1));
  const nextAttemptAt = new Date(Date.now() + delayMs).toISOString();
  const maxAttempts = Math.max(1, input.maxAttempts ?? 5);

  await db.query(
    `INSERT INTO channel_outbox (
       id, org_id, notification_log_id, channel, recipient, payload, reason,
       status, attempts, max_attempts, next_attempt_at, last_error
     )
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, 'pending', 0, $8, $9::timestamptz, $10)`,
    [
      id,
      input.orgId,
      input.notificationLogId ?? null,
      input.channel,
      input.recipient,
      JSON.stringify(input.payload),
      input.reason,
      maxAttempts,
      nextAttemptAt,
      input.lastError ?? null,
    ]
  );

  return id;
}

export async function applyWhatsAppDeliveryStatuses(
  orgId: string,
  statuses: WhatsAppDeliveryStatus[]
): Promise<number> {
  if (statuses.length === 0) return 0;
  const db = runner();
  let updatedCount = 0;

  for (const st of statuses) {
    if (!st.externalMessageId) continue;
    const rows = await db.query(
      `SELECT id, delivery_status
       FROM notification_logs
       WHERE org_id = $1 AND external_message_id = $2
       LIMIT 5`,
      [orgId, st.externalMessageId]
    );
    for (const row of rows) {
      const currentStatus = row.delivery_status as string | null;
      if (!shouldUpgradeDeliveryStatus(currentStatus, st.status)) {
        continue;
      }
      await db.query(
        `UPDATE notification_logs
         SET delivery_status = $3,
             last_error = CASE WHEN $3 = 'failed' THEN COALESCE($4, last_error) ELSE NULL END,
             updated_at = NOW()
         WHERE id = $1 AND org_id = $2`,
        [row.id, orgId, st.status, st.errorDetail ?? null]
      );
      updatedCount++;
    }
  }

  return updatedCount;
}

export async function processChannelOutboxBatch(
  limit: number = 25
): Promise<{ processed: number; sent: number; retried: number; deadLettered: number }> {
  const db = runner();
  const safeLimit = Math.max(1, Math.min(100, limit));

  const claimed = await db.query(
    `UPDATE channel_outbox
     SET status = 'processing', updated_at = NOW()
     WHERE id IN (
       SELECT id
       FROM channel_outbox
       WHERE status IN ('pending', 'failed') AND next_attempt_at <= NOW()
       ORDER BY next_attempt_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
    [safeLimit]
  );

  let sent = 0;
  let retried = 0;
  let deadLettered = 0;

  for (const row of claimed) {
    const outboxId = row.id as string;
    const orgId = row.org_id as string;
    const channel = row.channel as 'whatsapp' | 'telegram';
    const recipient = row.recipient as string;
    const payload = (row.payload || {}) as ChannelOutboxPayload;
    const notificationLogId = (row.notification_log_id as string | null) ?? null;
    const attempts = Number(row.attempts ?? 0) + 1;
    const maxAttempts = Number(row.max_attempts ?? 5);

    let ok = false;
    let externalMessageId: string | undefined;
    let errMsg: string | undefined;

    try {
      const chRows = await db.query(
        `SELECT credentials_ref
         FROM channel_accounts
         WHERE org_id = $1 AND channel = $2 AND is_active = TRUE
         LIMIT 1`,
        [orgId, channel]
      );
      const credentialsRef = chRows[0]?.credentials_ref as string | undefined;
      if (!credentialsRef) {
        errMsg = `No active ${channel} channel account`;
      } else {
        const creds = decryptSecret(credentialsRef);
        if (channel === 'whatsapp') {
          const recipientTarget = recipient.replace(/[^\d]/g, '') || recipient;
          const res = payload.templateName
            ? await whatsappAdapter.sendTemplate(
                recipientTarget,
                payload.templateName,
                payload.templateParams || {},
                payload.lang || 'ar',
                creds
              )
            : await whatsappAdapter.send(
                recipientTarget,
                { text: payload.text || '', buttons: payload.buttons },
                creds
              );
          ok = res.ok;
          externalMessageId = res.externalMessageId;
          errMsg = res.error;
        } else {
          const res = await telegramAdapter.send(
            recipient,
            { text: payload.text || '', buttons: payload.buttons },
            creds
          );
          ok = res.ok;
          externalMessageId = res.externalMessageId;
          errMsg = res.error;
        }
      }
    } catch (err) {
      ok = false;
      errMsg = err instanceof Error ? err.message : 'Outbox delivery error';
    }

    if (ok) {
      await db.query(
        `UPDATE channel_outbox
         SET status = 'sent',
             attempts = $2,
             external_message_id = COALESCE($3, external_message_id),
             last_error = NULL,
             updated_at = NOW()
         WHERE id = $1`,
        [outboxId, attempts, externalMessageId ?? null]
      );
      if (notificationLogId) {
        await db.query(
          `UPDATE notification_logs
           SET delivery_status = 'sent',
               external_message_id = COALESCE($3, external_message_id),
               last_error = NULL,
               updated_at = NOW()
           WHERE id = $1 AND org_id = $2`,
          [notificationLogId, orgId, externalMessageId ?? null]
        );
      }
      sent++;
      continue;
    }

    const shouldDeadLetter = attempts >= maxAttempts || !isRetryableChannelError(errMsg);
    if (shouldDeadLetter) {
      await db.query(
        `UPDATE channel_outbox
         SET status = 'dead_letter',
             attempts = $2,
             last_error = $3,
             updated_at = NOW()
         WHERE id = $1`,
        [outboxId, attempts, errMsg ?? 'Permanent channel failure']
      );
      if (notificationLogId) {
        await db.query(
          `UPDATE notification_logs
           SET delivery_status = 'failed',
               last_error = $3,
               updated_at = NOW()
           WHERE id = $1 AND org_id = $2`,
          [notificationLogId, orgId, errMsg ?? 'Permanent channel failure']
        );
      }
      logger.error('channel_outbox_dead_letter', { outboxId, orgId, channel, errMsg });
      deadLettered++;
    } else {
      const nextRetryIso = new Date(Date.now() + computeNextOutboxDelayMs(attempts)).toISOString();
      await db.query(
        `UPDATE channel_outbox
         SET status = 'failed',
             attempts = $2,
             next_attempt_at = $3::timestamptz,
             last_error = $4,
             updated_at = NOW()
         WHERE id = $1`,
        [outboxId, attempts, nextRetryIso, errMsg ?? 'Retryable channel error']
      );
      if (notificationLogId) {
        await db.query(
          `UPDATE notification_logs
           SET last_error = $3,
               updated_at = NOW()
           WHERE id = $1 AND org_id = $2`,
          [notificationLogId, orgId, errMsg ?? 'Retry scheduled']
        );
      }
      retried++;
    }
  }

  return {
    processed: claimed.length,
    sent,
    retried,
    deadLettered,
  };
}

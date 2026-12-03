import crypto from 'node:crypto';
import { requireDb } from '@/data/db';
import { decryptSecret } from '@/lib/crypto';
import { withDbRetry } from '@/lib/resilience/dbRetry';
import { enqueueChannelOutbox, isRetryableChannelError } from './outbox';
import { telegramAdapter } from './telegram';
import { whatsappAdapter } from './whatsapp';
import type { QuickReplyButton } from './types';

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

export interface DispatchMessageInput {
  orgId: string;
  contactId?: string | null;
  contactPhone: string;
  appointmentId?: string | null;
  reason: string;
  text: string;
  buttons?: QuickReplyButton[];
  templateName?: string;
  templateParams?: Record<string, string>;
  lang?: 'ar' | 'en';
}

export async function sendPatientChannelMessage(
  input: DispatchMessageInput
): Promise<{
  channel: string;
  deliveryStatus: 'sent' | 'queued' | 'failed' | 'skipped' | 'log';
  error?: string;
}> {
  const db = runner();

  // Prefer active WhatsApp conversation or fallback to Telegram conversation
  const convRows = await db.query(
    `SELECT channel, external_chat_id
     FROM bot_conversations
     WHERE org_id = $1 AND contact_phone = $2 AND channel IN ('whatsapp', 'telegram')
     ORDER BY CASE WHEN channel = 'whatsapp' THEN 0 ELSE 1 END, last_message_at DESC
     LIMIT 1`,
    [input.orgId, input.contactPhone]
  );

  let channel = 'log';
  let deliveryStatus: 'sent' | 'queued' | 'failed' | 'skipped' | 'log' = 'skipped';
  let externalMessageId: string | undefined;
  let errorMsg: string | undefined;

  const preferredChannel = (convRows[0]?.channel as 'whatsapp' | 'telegram' | undefined) ?? 'whatsapp';
  const recipientChatId =
    (convRows[0]?.external_chat_id as string | undefined) ||
    input.contactPhone.replace(/[^\d]/g, '');

  const chRows = await db.query(
    `SELECT channel, credentials_ref
     FROM channel_accounts
     WHERE org_id = $1 AND channel = $2 AND is_active = TRUE
     LIMIT 1`,
    [input.orgId, preferredChannel]
  );

  const account = chRows[0];
  let outboxRecipient = input.contactPhone;

  if (account?.credentials_ref && (preferredChannel === 'whatsapp' || convRows[0]?.external_chat_id)) {
    try {
      const creds = decryptSecret(account.credentials_ref as string);
      channel = preferredChannel;
      if (preferredChannel === 'whatsapp') {
        outboxRecipient = recipientChatId;
        const res = input.templateName
          ? await whatsappAdapter.sendTemplate(
              recipientChatId,
              input.templateName,
              input.templateParams || {},
              input.lang || 'ar',
              creds
            )
          : await whatsappAdapter.send(
              recipientChatId,
              { text: input.text, buttons: input.buttons },
              creds
            );
        deliveryStatus = res.ok ? 'sent' : 'failed';
        externalMessageId = res.externalMessageId;
        errorMsg = res.error;
      } else {
        outboxRecipient = convRows[0].external_chat_id as string;
        const res = await telegramAdapter.send(
          outboxRecipient,
          { text: input.text, buttons: input.buttons },
          creds
        );
        deliveryStatus = res.ok ? 'sent' : 'failed';
        externalMessageId = res.externalMessageId;
        errorMsg = res.error;
      }
    } catch (err) {
      deliveryStatus = 'failed';
      errorMsg = err instanceof Error ? err.message : 'Channel send error';
    }
  }

  const shouldEnqueue =
    deliveryStatus === 'failed' &&
    (channel === 'whatsapp' || channel === 'telegram') &&
    isRetryableChannelError(errorMsg);

  const loggedStatus = shouldEnqueue ? 'queued' : deliveryStatus;
  const logId = makeId('ntf');

  await db.query(
    `INSERT INTO notification_logs (
       id, org_id, appointment_id, contact_id, channel, recipient, message_text,
       reason, delivery_status, external_message_id, last_error
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      logId,
      input.orgId,
      input.appointmentId ?? null,
      input.contactId ?? null,
      channel,
      input.contactPhone,
      input.text,
      input.reason,
      loggedStatus,
      externalMessageId ?? null,
      errorMsg ?? null,
    ]
  );

  if (shouldEnqueue && (channel === 'whatsapp' || channel === 'telegram')) {
    await enqueueChannelOutbox({
      orgId: input.orgId,
      notificationLogId: logId,
      channel,
      recipient: outboxRecipient,
      payload: {
        text: input.text,
        buttons: input.buttons,
        templateName: input.templateName,
        templateParams: input.templateParams,
        lang: input.lang,
      },
      reason: input.reason,
      lastError: errorMsg ?? null,
    });
    deliveryStatus = 'queued';
  }

  return { channel, deliveryStatus, error: errorMsg };
}

export async function sendStaffWhatsAppMessage(params: {
  orgId: string;
  phone: string;
  text: string;
  reason: string;
}): Promise<{ ok: boolean }> {
  const res = await sendPatientChannelMessage({
    orgId: params.orgId,
    contactPhone: params.phone,
    reason: params.reason,
    text: params.text,
  });
  return { ok: res.deliveryStatus === 'sent' || res.deliveryStatus === 'queued' };
}

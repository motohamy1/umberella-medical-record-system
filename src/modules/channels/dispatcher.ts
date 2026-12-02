import crypto from 'node:crypto';
import { requireDb } from '@/data/db';
import { decryptSecret } from '@/lib/crypto';
import { telegramAdapter } from './telegram';
import { whatsappAdapter } from './whatsapp';
import type { QuickReplyButton } from './types';

type Row = Record<string, unknown>;
interface SqlRunner {
  query: (text: string, params?: unknown[]) => Promise<Row[]>;
}
function runner(): SqlRunner {
  return requireDb() as unknown as SqlRunner;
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
): Promise<{ channel: string; deliveryStatus: 'sent' | 'failed' | 'log'; error?: string }> {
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
  let deliveryStatus: 'sent' | 'failed' | 'log' = 'log';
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
  if (account?.credentials_ref) {
    try {
      const creds = decryptSecret(account.credentials_ref as string);
      channel = preferredChannel;
      if (preferredChannel === 'whatsapp') {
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
        errorMsg = res.error;
      } else if (convRows[0]?.external_chat_id) {
        const res = await telegramAdapter.send(
          convRows[0].external_chat_id as string,
          { text: input.text, buttons: input.buttons },
          creds
        );
        deliveryStatus = res.ok ? 'sent' : 'failed';
        errorMsg = res.error;
      }
    } catch (err) {
      deliveryStatus = 'failed';
      errorMsg = err instanceof Error ? err.message : 'Channel send error';
    }
  }

  await db.query(
    `INSERT INTO notification_logs (id, org_id, appointment_id, contact_id, channel, recipient, message_text, reason, delivery_status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      makeId('ntf'),
      input.orgId,
      input.appointmentId ?? null,
      input.contactId ?? null,
      channel,
      input.contactPhone,
      input.text,
      input.reason,
      deliveryStatus === 'log' ? 'sent' : deliveryStatus,
    ]
  );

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
  return { ok: res.deliveryStatus !== 'failed' };
}

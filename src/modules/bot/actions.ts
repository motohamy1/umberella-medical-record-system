'use server';

import crypto from 'node:crypto';
import { requireStaffPermission } from '@/lib/auth/context';
import { requireDb } from '@/data/db';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { telegramAdapter } from '@/modules/channels/telegram';
import { whatsappAdapter } from '@/modules/channels/whatsapp';
import type { QuickReplyButton } from '@/modules/channels/types';
import { handleInboundMessage, type BotHandleResult } from './service';

type Row = Record<string, unknown>;
interface SqlRunner {
  query: (text: string, params?: unknown[]) => Promise<Row[]>;
}
function runner(): SqlRunner {
  return requireDb() as unknown as SqlRunner;
}

export interface InboxConversation {
  id: string;
  orgId: string;
  channel: string;
  externalChatId: string;
  contactName: string | null;
  contactPhone: string | null;
  state: 'bot' | 'handed_off' | 'closed';
  handoffReason: string | null;
  lastMessageAt: string;
  messages: Array<{
    id: string;
    direction: 'inbound' | 'outbound';
    senderType: string;
    text: string;
    buttons: QuickReplyButton[];
    createdAt: string;
  }>;
}

export interface BotActionResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

async function requireReception(orgId: string) {
  return requireStaffPermission('canManageReception', { orgId });
}

export async function fetchInboxConversationsAction(
  orgId: string
): Promise<BotActionResult<InboxConversation[]>> {
  try {
    await requireReception(orgId);
    const db = runner();
    const convs = await db.query(
      `SELECT id, org_id, channel, external_chat_id, contact_name, contact_phone, state, handoff_reason, last_message_at
       FROM bot_conversations
       WHERE org_id = $1
       ORDER BY last_message_at DESC
       LIMIT 40`,
      [orgId]
    );
    const msgs = await db.query(
      `SELECT id, conversation_id, direction, sender_type, text, buttons, created_at
       FROM bot_messages
       WHERE org_id = $1
       ORDER BY created_at ASC`,
      [orgId]
    );

    const byConv = new Map<string, InboxConversation['messages']>();
    for (const m of msgs) {
      const cid = m.conversation_id as string;
      const list = byConv.get(cid) || [];
      list.push({
        id: m.id as string,
        direction: m.direction as 'inbound' | 'outbound',
        senderType: m.sender_type as string,
        text: m.text as string,
        buttons: Array.isArray(m.buttons) ? (m.buttons as QuickReplyButton[]) : [],
        createdAt: new Date(m.created_at as string).toISOString(),
      });
      byConv.set(cid, list);
    }

    return {
      success: true,
      data: convs.map((c) => ({
        id: c.id as string,
        orgId: c.org_id as string,
        channel: c.channel as string,
        externalChatId: c.external_chat_id as string,
        contactName: (c.contact_name as string | null) ?? null,
        contactPhone: (c.contact_phone as string | null) ?? null,
        state: c.state as 'bot' | 'handed_off' | 'closed',
        handoffReason: (c.handoff_reason as string | null) ?? null,
        lastMessageAt: new Date(c.last_message_at as string).toISOString(),
        messages: byConv.get(c.id as string) || [],
      })),
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to load inbox' };
  }
}

export async function toggleConversationStateAction(input: {
  orgId: string;
  conversationId: string;
  state: 'bot' | 'handed_off';
}): Promise<BotActionResult<{ ok: true }>> {
  try {
    await requireReception(input.orgId);
    await runner().query(
      `UPDATE bot_conversations SET state = $3, handoff_reason = CASE WHEN $3 = 'bot' THEN NULL ELSE handoff_reason END
       WHERE id = $1 AND org_id = $2`,
      [input.conversationId, input.orgId, input.state]
    );
    return { success: true, data: { ok: true } };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to update conversation' };
  }
}

export async function sendStaffInboxReplyAction(input: {
  orgId: string;
  conversationId: string;
  text: string;
}): Promise<BotActionResult<{ ok: true }>> {
  try {
    await requireReception(input.orgId);
    const clean = input.text.trim();
    if (!clean) throw new Error('Message cannot be empty');

    const db = runner();
    const convRows = await db.query(
      `SELECT channel, external_chat_id FROM bot_conversations WHERE id = $1 AND org_id = $2 LIMIT 1`,
      [input.conversationId, input.orgId]
    );
    const conv = convRows[0];
    if (!conv) throw new Error('Conversation not found');

    // Deliver live over WhatsApp or Telegram when active channel exists
    if (conv.channel === 'telegram' || conv.channel === 'whatsapp') {
      const chRows = await db.query(
        `SELECT credentials_ref FROM channel_accounts
         WHERE org_id = $1 AND channel = $2 AND is_active = TRUE LIMIT 1`,
        [input.orgId, conv.channel]
      );
      if (chRows[0]?.credentials_ref) {
        const creds = decryptSecret(chRows[0].credentials_ref as string);
        if (conv.channel === 'telegram') {
          await telegramAdapter.send(conv.external_chat_id as string, { text: clean }, creds);
        } else {
          await whatsappAdapter.send(conv.external_chat_id as string, { text: clean }, creds);
        }
      }
    }

    await db.query(
      `INSERT INTO bot_messages (id, org_id, conversation_id, direction, sender_type, text)
       VALUES ($1, $2, $3, 'outbound', 'staff', $4)`,
      [`bmsg-${crypto.randomBytes(6).toString('hex')}`, input.orgId, input.conversationId, clean]
    );
    await db.query(
      `UPDATE bot_conversations SET state = 'handed_off', last_message_at = NOW() WHERE id = $1`,
      [input.conversationId]
    );
    return { success: true, data: { ok: true } };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to send reply' };
  }
}

export async function simulateBotTurnAction(input: {
  orgId: string;
  chatId: string;
  senderName: string;
  senderPhone?: string;
  text: string;
  callbackData?: string | null;
}): Promise<BotActionResult<BotHandleResult>> {
  try {
    await requireStaffPermission('canUseCopilotBriefs', { orgId: input.orgId });
    const result = await handleInboundMessage(
      input.orgId,
      {
        channel: 'simulator',
        externalChatId: input.chatId,
        externalMessageId: `sim_${Date.now()}`,
        senderName: input.senderName || 'Demo Patient',
        senderPhone: input.senderPhone || null,
        text: input.text,
        callbackData: input.callbackData ?? null,
        receivedAt: new Date().toISOString(),
      },
      ''
    );
    return { success: true, data: result };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Bot simulation failed' };
  }
}

export async function saveTelegramChannelAction(input: {
  orgId: string;
  displayName: string;
  botUsername: string;
  botToken: string;
}): Promise<BotActionResult<{ accountId: string; webhookSecret: string }>> {
  try {
    await requireStaffPermission('canManageSettings', { orgId: input.orgId });
    const accountId = `ch-${crypto.randomBytes(5).toString('hex')}`;
    const webhookSecret = crypto.randomBytes(16).toString('hex');
    const encryptedToken = encryptSecret(input.botToken.trim());
    await runner().query(
      `INSERT INTO channel_accounts (id, org_id, channel, display_name, external_id, credentials_ref, webhook_secret)
       VALUES ($1, $2, 'telegram', $3, $4, $5, $6)
       ON CONFLICT (org_id, channel, external_id)
       DO UPDATE SET display_name = EXCLUDED.display_name, credentials_ref = EXCLUDED.credentials_ref, is_active = TRUE`,
      [accountId, input.orgId, input.displayName.trim(), input.botUsername.trim(), encryptedToken, webhookSecret]
    );
    return { success: true, data: { accountId, webhookSecret } };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to save Telegram channel' };
  }
}

export async function saveWhatsAppChannelAction(input: {
  orgId: string;
  displayName: string;
  phoneNumberId: string;
  accessToken: string;
}): Promise<BotActionResult<{ accountId: string; verifyToken: string }>> {
  try {
    await requireStaffPermission('canManageSettings', { orgId: input.orgId });
    const accountId = `ch-${crypto.randomBytes(5).toString('hex')}`;
    const verifyToken = crypto.randomBytes(16).toString('hex');
    const encryptedCreds = encryptSecret(
      JSON.stringify({
        phoneNumberId: input.phoneNumberId.trim(),
        accessToken: input.accessToken.trim(),
      })
    );
    await runner().query(
      `INSERT INTO channel_accounts (id, org_id, channel, display_name, external_id, credentials_ref, webhook_secret)
       VALUES ($1, $2, 'whatsapp', $3, $4, $5, $6)
       ON CONFLICT (org_id, channel, external_id)
       DO UPDATE SET display_name = EXCLUDED.display_name, credentials_ref = EXCLUDED.credentials_ref, is_active = TRUE`,
      [accountId, input.orgId, input.displayName.trim(), input.phoneNumberId.trim(), encryptedCreds, verifyToken]
    );
    return { success: true, data: { accountId, verifyToken } };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to save WhatsApp channel' };
  }
}

export interface ReceptionBookingRow {
  id: string;
  contactName: string;
  contactPhone: string;
  dependentName: string | null;
  source: string;
  status: string;
  confirmationState: string;
  sessionDate: string;
  startAt: string;
  visitTypeNameAr: string | null;
  visitTypeNameEn: string | null;
  patientConfirmedAt: string | null;
  reminder24hSentAt: string | null;
  reminder2hSentAt: string | null;
  nextTurnNotifiedAt: string | null;
}

export interface ReceptionNotificationRow {
  id: string;
  channel: string;
  recipient: string;
  reason: string;
  deliveryStatus: string;
  messageText: string;
  createdAt: string;
}

export async function fetchReceptionBookingsAndLogsAction(orgId: string): Promise<
  BotActionResult<{
    bookings: ReceptionBookingRow[];
    notifications: ReceptionNotificationRow[];
  }>
> {
  try {
    await requireReception(orgId);
    const db = runner();
    const [bRows, nRows] = await Promise.all([
      db.query(
        `SELECT a.id, a.source, a.status, a.confirmation_state, a.session_date, a.start_at,
                a.dependent_name, a.patient_confirmed_at, a.reminder_24h_sent_at,
                a.reminder_2h_sent_at, a.next_turn_notified_at,
                c.name AS contact_name, c.phone AS contact_phone,
                v.name_ar AS vt_ar, v.name_en AS vt_en
         FROM appointments a
         LEFT JOIN contacts c ON c.id = a.contact_id
         LEFT JOIN visit_types v ON v.id = a.visit_type_id
         WHERE a.org_id = $1
         ORDER BY a.created_at DESC
         LIMIT 40`,
        [orgId]
      ),
      db.query(
        `SELECT id, channel, recipient, reason, delivery_status, message_text, created_at
         FROM notification_logs
         WHERE org_id = $1
         ORDER BY created_at DESC
         LIMIT 40`,
        [orgId]
      ),
    ]);

    return {
      success: true,
      data: {
        bookings: bRows.map((r) => ({
          id: r.id as string,
          contactName: (r.contact_name as string) || '—',
          contactPhone: (r.contact_phone as string) || '—',
          dependentName: (r.dependent_name as string | null) ?? null,
          source: (r.source as string) || 'desk',
          status: (r.status as string) || 'booked',
          confirmationState: (r.confirmation_state as string) || 'confirmed',
          sessionDate: (r.session_date as string) || '',
          startAt: new Date(r.start_at as string).toISOString(),
          visitTypeNameAr: (r.vt_ar as string | null) ?? null,
          visitTypeNameEn: (r.vt_en as string | null) ?? null,
          patientConfirmedAt: r.patient_confirmed_at ? new Date(r.patient_confirmed_at as string).toISOString() : null,
          reminder24hSentAt: r.reminder_24h_sent_at ? new Date(r.reminder_24h_sent_at as string).toISOString() : null,
          reminder2hSentAt: r.reminder_2h_sent_at ? new Date(r.reminder_2h_sent_at as string).toISOString() : null,
          nextTurnNotifiedAt: r.next_turn_notified_at ? new Date(r.next_turn_notified_at as string).toISOString() : null,
        })),
        notifications: nRows.map((n) => ({
          id: n.id as string,
          channel: (n.channel as string) || 'log',
          recipient: (n.recipient as string) || '',
          reason: (n.reason as string) || '',
          deliveryStatus: (n.delivery_status as string) || 'sent',
          messageText: (n.message_text as string) || '',
          createdAt: new Date(n.created_at as string).toISOString(),
        })),
      },
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to load reception logs' };
  }
}

export async function deleteContactOnRequestAction(input: {
  orgId: string;
  contactId: string;
}): Promise<BotActionResult<{ ok: true }>> {
  try {
    await requireReception(input.orgId);
    await runner().query(
      `UPDATE contacts
       SET name = 'Deleted Contact',
           phone = 'deleted-' || id,
           channel_ids = '{}'::jsonb,
           deleted_at = NOW()
       WHERE id = $1 AND org_id = $2`,
      [input.contactId, input.orgId]
    );
    return { success: true, data: { ok: true } };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to anonymize contact' };
  }
}

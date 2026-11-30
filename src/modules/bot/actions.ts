'use server';

import crypto from 'node:crypto';
import { auth } from '@/lib/auth/server';
import { requireDb } from '@/data/db';
import { encryptSecret } from '@/lib/crypto';
import { telegramAdapter } from '@/modules/channels/telegram';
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

async function requireStaff() {
  const { data } = await auth.getSession();
  if (!data?.user) throw new Error('UNAUTHORIZED');
  return data.user;
}

export async function fetchInboxConversationsAction(
  orgId: string
): Promise<BotActionResult<InboxConversation[]>> {
  try {
    await requireStaff();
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
    await requireStaff();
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
    await requireStaff();
    const clean = input.text.trim();
    if (!clean) throw new Error('Message cannot be empty');

    const db = runner();
    const convRows = await db.query(
      `SELECT channel, external_chat_id FROM bot_conversations WHERE id = $1 AND org_id = $2 LIMIT 1`,
      [input.conversationId, input.orgId]
    );
    const conv = convRows[0];
    if (!conv) throw new Error('Conversation not found');

    // If Telegram channel is configured for this org, deliver live via Telegram API
    if (conv.channel === 'telegram') {
      const chRows = await db.query(
        `SELECT credentials_ref FROM channel_accounts
         WHERE org_id = $1 AND channel = 'telegram' AND is_active = TRUE LIMIT 1`,
        [input.orgId]
      );
      if (chRows[0]?.credentials_ref) {
        await telegramAdapter.send(
          conv.external_chat_id as string,
          { text: clean },
          chRows[0].credentials_ref as string
        );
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
    await requireStaff();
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
    await requireStaff();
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
    await requireStaff();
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

export async function deleteContactOnRequestAction(input: {
  orgId: string;
  contactId: string;
}): Promise<BotActionResult<{ ok: true }>> {
  try {
    await requireStaff();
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

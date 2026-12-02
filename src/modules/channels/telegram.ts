import crypto from 'node:crypto';
import type {
  ChannelAdapter,
  ChannelSendResult,
  NormalizedInboundMessage,
  OutboundMessage,
} from './types';

interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramUpdate {
  update_id?: number;
  message?: {
    message_id: number;
    date: number;
    text?: string;
    voice?: { file_id: string; mime_type?: string };
    audio?: { file_id: string; mime_type?: string };
    contact?: { phone_number?: string; first_name?: string; last_name?: string };
    chat: { id: number };
    from?: TelegramUser;
  };
  callback_query?: {
    id: string;
    data?: string;
    from: TelegramUser;
    message?: { message_id: number; chat: { id: number } };
  };
}

function fullName(user?: TelegramUser): string | null {
  if (!user) return null;
  const parts = [user.first_name, user.last_name].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : user.username || null;
}

export class TelegramAdapter implements ChannelAdapter {
  readonly channel = 'telegram' as const;

  verifyWebhook(headers: Headers, _rawBody: string, secret: string): boolean {
    if (!secret) return false;
    const provided = headers.get('x-telegram-bot-api-secret-token') || '';
    const a = Buffer.from(provided);
    const b = Buffer.from(secret);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  receive(payload: unknown): NormalizedInboundMessage | null {
    const update = payload as TelegramUpdate | null;
    if (!update || typeof update !== 'object') return null;

    if (update.callback_query?.message) {
      const cq = update.callback_query;
      return {
        channel: 'telegram',
        externalChatId: String(cq.message!.chat.id),
        externalMessageId: `cb_${cq.id}`,
        senderName: fullName(cq.from),
        senderPhone: null,
        text: cq.data || '',
        callbackData: cq.data || null,
        callbackQueryId: cq.id,
        receivedAt: new Date().toISOString(),
      };
    }

    if (update.message) {
      const msg = update.message;
      const audioMediaId = msg.voice?.file_id || msg.audio?.file_id || null;
      const audioMimeType = msg.voice?.mime_type || msg.audio?.mime_type || (audioMediaId ? 'audio/ogg' : null);
      const text =
        msg.text?.trim() ||
        (msg.contact?.phone_number ? msg.contact.phone_number : '') ||
        (audioMediaId ? '[voice_note]' : '');
      if (!text) return null;
      return {
        channel: 'telegram',
        externalChatId: String(msg.chat.id),
        externalMessageId: String(msg.message_id),
        senderName: fullName(msg.from),
        senderPhone: msg.contact?.phone_number || null,
        text,
        callbackData: null,
        audioMediaId,
        audioMimeType,
        receivedAt: new Date(msg.date * 1000).toISOString(),
      };
    }

    return null;
  }

  async downloadMedia(
    fileId: string,
    botToken: string
  ): Promise<{ base64: string; mimeType: string } | null> {
    try {
      if (!botToken || botToken === 'demo') return null;
      const infoRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`);
      if (!infoRes.ok) return null;
      const info = (await infoRes.json()) as { ok?: boolean; result?: { file_path?: string } };
      const filePath = info.result?.file_path;
      if (!filePath) return null;
      const fileRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`);
      if (!fileRes.ok) return null;
      const buf = Buffer.from(await fileRes.arrayBuffer());
      return {
        base64: buf.toString('base64'),
        mimeType: 'audio/ogg',
      };
    } catch {
      return null;
    }
  }

  async send(
    to: string,
    message: OutboundMessage,
    botToken: string
  ): Promise<ChannelSendResult> {
    if (!botToken || botToken === 'demo') {
      return { ok: true, externalMessageId: `tg_dry_${Date.now()}` };
    }

    const body: Record<string, unknown> = {
      chat_id: to,
      text: message.text,
      disable_web_page_preview: true,
    };

    if (message.buttons && message.buttons.length > 0) {
      body.reply_markup = {
        inline_keyboard: message.buttons.map((btn) => [
          { text: btn.label, callback_data: btn.id.slice(0, 64) },
        ]),
      };
    }

    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, error: `Telegram HTTP ${res.status}: ${errText.slice(0, 200)}` };
    }

    const data = (await res.json()) as { ok?: boolean; result?: { message_id?: number } };
    return {
      ok: Boolean(data.ok),
      externalMessageId: data.result?.message_id ? String(data.result.message_id) : undefined,
    };
  }

  async answerCallbackQuery(callbackQueryId: string, botToken: string): Promise<void> {
    if (!botToken || botToken === 'demo') return;
    await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: callbackQueryId }),
    }).catch(() => {});
  }

  async sendTemplate(
    to: string,
    templateName: string,
    params: Record<string, string>,
    lang: 'ar' | 'en',
    botToken: string
  ): Promise<ChannelSendResult> {
    const summary = Object.values(params).join(' · ');
    const text =
      lang === 'ar'
        ? `[${templateName}] ${summary}`
        : `[${templateName}] ${summary}`;
    return this.send(to, { text }, botToken);
  }
}

export const telegramAdapter = new TelegramAdapter();

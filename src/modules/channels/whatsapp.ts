import crypto from 'node:crypto';
import type {
  ChannelAdapter,
  ChannelSendResult,
  NormalizedInboundMessage,
  OutboundMessage,
} from './types';
import type { WhatsAppDeliveryStatus } from './outbox';

interface WhatsAppCredentials {
  phoneNumberId: string;
  accessToken: string;
}

interface WhatsAppWebhookPayload {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      value?: {
        contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
        messages?: Array<{
          id: string;
          from: string;
          timestamp: string;
          type: string;
          text?: { body?: string };
          audio?: { id?: string; mime_type?: string; voice?: boolean };
          interactive?: {
            type?: string;
            button_reply?: { id?: string; title?: string };
            list_reply?: { id?: string; title?: string };
          };
        }>;
        statuses?: Array<{
          id?: string;
          status?: string;
          recipient_id?: string;
          timestamp?: string;
          errors?: Array<{ code?: number; title?: string; message?: string }>;
        }>;
      };
    }>;
  }>;
}

function parseCredentials(raw: string): WhatsAppCredentials {
  if (raw === 'demo') return { phoneNumberId: 'demo', accessToken: 'demo' };
  try {
    const parsed = JSON.parse(raw) as Partial<WhatsAppCredentials>;
    if (parsed.phoneNumberId && parsed.accessToken) {
      return { phoneNumberId: parsed.phoneNumberId, accessToken: parsed.accessToken };
    }
  } catch {
    // Support "phoneNumberId:accessToken" shorthand
    const [phoneNumberId, accessToken] = raw.split(':');
    if (phoneNumberId && accessToken) return { phoneNumberId, accessToken };
  }
  throw new Error('Invalid WhatsApp Cloud API credentials format');
}

export class WhatsAppCloudAdapter implements ChannelAdapter {
  readonly channel = 'whatsapp' as const;

  verifyWebhook(headers: Headers, rawBody: string, appSecret: string): boolean {
    if (!appSecret) return false;
    const sigHeader = headers.get('x-hub-signature-256') || '';
    if (!sigHeader.startsWith('sha256=')) return false;
    const provided = sigHeader.slice('sha256='.length);
    const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  verifyChallenge(searchParams: URLSearchParams, verifyToken: string): string | null {
    const mode = searchParams.get('hub.mode');
    const token = searchParams.get('hub.verify_token');
    const challenge = searchParams.get('hub.challenge');
    if (mode !== 'subscribe' || !token || !verifyToken || !challenge) {
      return null;
    }
    const a = Buffer.from(token, 'utf8');
    const b = Buffer.from(verifyToken, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    return challenge;
  }

  receiveAll(payload: unknown): NormalizedInboundMessage[] {
    const body = payload as WhatsAppWebhookPayload | null;
    const out: NormalizedInboundMessage[] = [];
    for (const entry of body?.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        const contacts = value?.contacts ?? [];
        for (const msg of value?.messages ?? []) {
          const contactName =
            contacts.find((c) => c.wa_id === msg.from)?.profile?.name ??
            contacts[0]?.profile?.name ??
            null;
          const callbackData =
            msg.interactive?.button_reply?.id ?? msg.interactive?.list_reply?.id ?? null;
          const audioMediaId = msg.audio?.id ?? null;
          const audioMimeType = msg.audio?.mime_type ?? null;
          const text =
            msg.text?.body?.trim() ||
            msg.interactive?.button_reply?.title ||
            msg.interactive?.list_reply?.title ||
            callbackData ||
            (audioMediaId ? '[voice_note]' : '');

          if (!text) continue;

          out.push({
            channel: 'whatsapp',
            externalChatId: msg.from,
            externalMessageId: msg.id,
            senderName: contactName,
            senderPhone: `+${msg.from.replace(/^\+/, '')}`,
            text,
            callbackData,
            audioMediaId,
            audioMimeType,
            receivedAt: msg.timestamp
              ? new Date(Number(msg.timestamp) * 1000).toISOString()
              : new Date().toISOString(),
          });
        }
      }
    }
    return out;
  }

  receive(payload: unknown): NormalizedInboundMessage | null {
    return this.receiveAll(payload)[0] ?? null;
  }

  extractStatuses(payload: unknown): WhatsAppDeliveryStatus[] {
    const body = payload as WhatsAppWebhookPayload | null;
    const statuses: WhatsAppDeliveryStatus[] = [];
    for (const entry of body?.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const st of change.value?.statuses ?? []) {
          if (
            !st.id ||
            (st.status !== 'sent' &&
              st.status !== 'delivered' &&
              st.status !== 'read' &&
              st.status !== 'failed')
          ) {
            continue;
          }
          const firstErr = st.errors?.[0];
          const errorDetail = firstErr
            ? [firstErr.code, firstErr.title, firstErr.message].filter(Boolean).join(': ')
            : undefined;
          statuses.push({
            externalMessageId: st.id,
            status: st.status,
            recipientId: st.recipient_id,
            errorDetail,
            timestamp: st.timestamp
              ? new Date(Number(st.timestamp) * 1000).toISOString()
              : undefined,
          });
        }
      }
    }
    return statuses;
  }

  async downloadMedia(
    mediaId: string,
    rawCredentials: string
  ): Promise<{ base64: string; mimeType: string } | null> {
    try {
      const creds = parseCredentials(rawCredentials);
      if (creds.accessToken === 'demo') return null;
      const metaRes = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, {
        headers: { Authorization: `Bearer ${creds.accessToken}` },
      });
      if (!metaRes.ok) return null;
      const meta = (await metaRes.json()) as { url?: string; mime_type?: string };
      if (!meta.url) return null;
      const binRes = await fetch(meta.url, {
        headers: { Authorization: `Bearer ${creds.accessToken}` },
      });
      if (!binRes.ok) return null;
      const buf = Buffer.from(await binRes.arrayBuffer());
      return {
        base64: buf.toString('base64'),
        mimeType: meta.mime_type || 'audio/ogg',
      };
    } catch {
      return null;
    }
  }

  async send(
    to: string,
    message: OutboundMessage,
    rawCredentials: string
  ): Promise<ChannelSendResult> {
    const creds = parseCredentials(rawCredentials);
    if (creds.accessToken === 'demo') {
      return { ok: true, externalMessageId: `wa_dry_${Date.now()}` };
    }

    const recipient = to.replace(/[^\d]/g, '');
    const payload: Record<string, unknown> =
      message.buttons && message.buttons.length > 0 && message.buttons.length <= 3
        ? {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: recipient,
            type: 'interactive',
            interactive: {
              type: 'button',
              body: { text: message.text },
              action: {
                buttons: message.buttons.map((b) => ({
                  type: 'reply',
                  reply: { id: b.id.slice(0, 256), title: b.label.slice(0, 20) },
                })),
              },
            },
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: recipient,
            type: 'text',
            text: { preview_url: false, body: message.text },
          };

    const res = await fetch(
      `https://graph.facebook.com/v21.0/${creds.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, error: `WhatsApp HTTP ${res.status}: ${errText.slice(0, 200)}` };
    }

    const data = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { ok: true, externalMessageId: data.messages?.[0]?.id };
  }

  async sendTemplate(
    to: string,
    templateName: string,
    params: Record<string, string>,
    lang: 'ar' | 'en',
    rawCredentials: string
  ): Promise<ChannelSendResult> {
    const creds = parseCredentials(rawCredentials);
    if (creds.accessToken === 'demo') {
      return { ok: true, externalMessageId: `wa_tpl_dry_${Date.now()}` };
    }

    const recipient = to.replace(/[^\d]/g, '');
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${creds.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: recipient,
          type: 'template',
          template: {
            name: templateName,
            language: { code: lang === 'ar' ? 'ar_EG' : 'en_US' },
            components: [
              {
                type: 'body',
                parameters: Object.values(params).map((val) => ({ type: 'text', text: val })),
              },
            ],
          },
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, error: `WhatsApp Template HTTP ${res.status}: ${errText.slice(0, 200)}` };
    }

    const data = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { ok: true, externalMessageId: data.messages?.[0]?.id };
  }
}

export const whatsappAdapter = new WhatsAppCloudAdapter();

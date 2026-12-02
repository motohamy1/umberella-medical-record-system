export type ChannelType = 'telegram' | 'whatsapp' | 'sms' | 'simulator';

export interface QuickReplyButton {
  id: string;
  label: string;
}

export interface NormalizedInboundMessage {
  channel: ChannelType;
  externalChatId: string;
  externalMessageId: string;
  senderName: string | null;
  senderPhone: string | null;
  text: string;
  callbackData: string | null;
  callbackQueryId?: string | null;
  audioMediaId?: string | null;
  audioMimeType?: string | null;
  audioBase64?: string | null;
  receivedAt: string;
}

export interface OutboundMessage {
  text: string;
  buttons?: QuickReplyButton[];
}

export interface ChannelSendResult {
  ok: boolean;
  externalMessageId?: string;
  error?: string;
}

export interface ChannelAdapter {
  readonly channel: ChannelType;
  verifyWebhook(headers: Headers, rawBody: string, secret: string): boolean;
  receive(payload: unknown): NormalizedInboundMessage | null;
  send(to: string, message: OutboundMessage, credentials: string): Promise<ChannelSendResult>;
  sendTemplate(
    to: string,
    templateName: string,
    params: Record<string, string>,
    lang: 'ar' | 'en',
    credentials: string
  ): Promise<ChannelSendResult>;
}

import { NextRequest, NextResponse } from 'next/server';
import { requireDb } from '@/data/db';
import { decryptSecret } from '@/lib/crypto';
import { checkRateLimit } from '@/lib/rateLimit';
import { logger } from '@/lib/logger';
import { withDbRetry } from '@/lib/resilience/dbRetry';
import { enqueueChannelOutbox, isRetryableChannelError } from '@/modules/channels/outbox';
import { telegramAdapter } from '@/modules/channels/telegram';
import { handleInboundMessage } from '@/modules/bot/service';

type Row = Record<string, unknown>;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ accountId: string }> }
) {
  const { accountId } = await context.params;
  const rl = await checkRateLimit({ key: `wh:tg:${accountId}`, limit: 120, windowSec: 60 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const rawBody = await req.text();

  const db = requireDb() as unknown as {
    query: (text: string, params?: unknown[]) => Promise<Row[]>;
  };

  const rows = await withDbRetry(() =>
    db.query(
      `SELECT id, org_id, credentials_ref, webhook_secret, is_active
       FROM channel_accounts
       WHERE id = $1 AND channel = 'telegram' AND is_active = TRUE
       LIMIT 1`,
      [accountId]
    )
  );

  const account = rows[0];
  if (!account) {
    return NextResponse.json({ error: 'Channel account not found' }, { status: 404 });
  }

  const secret = account.webhook_secret as string;
  if (!telegramAdapter.verifyWebhook(req.headers, rawBody, secret)) {
    logger.warn('telegram_webhook_invalid_signature', { accountId });
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const normalized = telegramAdapter.receive(payload);
  if (!normalized) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const botToken = decryptSecret(account.credentials_ref as string);
  if (normalized.callbackQueryId) {
    await telegramAdapter.answerCallbackQuery(normalized.callbackQueryId, botToken);
  }
  if (normalized.audioMediaId) {
    const media = await telegramAdapter.downloadMedia(normalized.audioMediaId, botToken);
    if (media) {
      normalized.audioBase64 = media.base64;
      normalized.audioMimeType = media.mimeType;
    }
  }

  const orgId = account.org_id as string;
  const baseUrl = req.nextUrl.origin;
  const result = await handleInboundMessage(orgId, normalized, baseUrl);

  if (result.duplicate) {
    return NextResponse.json({
      ok: true,
      duplicate: true,
      conversationId: result.conversationId,
    });
  }

  let queuedReply = false;
  if (result.reply) {
    const sendRes = await telegramAdapter.send(normalized.externalChatId, result.reply, botToken);
    if (!sendRes.ok) {
      logger.error('telegram_send_failed', { accountId, error: sendRes.error });
      if (isRetryableChannelError(sendRes.error)) {
        await enqueueChannelOutbox({
          orgId,
          channel: 'telegram',
          recipient: normalized.externalChatId,
          payload: { text: result.reply.text, buttons: result.reply.buttons },
          reason: 'bot_reply',
          lastError: sendRes.error ?? null,
        });
        queuedReply = true;
      }
    }
  }

  return NextResponse.json({
    ok: true,
    conversationId: result.conversationId,
    handedOff: result.handedOff,
    queuedReply,
  });
}

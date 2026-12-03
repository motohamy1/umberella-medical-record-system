import { describe, it, expect } from 'vitest';
import { whatsappAdapter } from '@/modules/channels/whatsapp';
import {
  computeNextOutboxDelayMs,
  isRetryableChannelError,
  shouldUpgradeDeliveryStatus,
} from '@/modules/channels/outbox';

describe('Pillar 3 Channels, Outbox & Webhook Resilience', () => {
  it('extracts all batched inbound WhatsApp messages and preserves contact matching', () => {
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [
                  { wa_id: '201001112223', profile: { name: 'Ahmed' } },
                  { wa_id: '201009998887', profile: { name: 'Sara' } },
                ],
                messages: [
                  {
                    id: 'wamid.1',
                    from: '201001112223',
                    timestamp: '1764710400',
                    type: 'text',
                    text: { body: 'عايز احجز بكرة' },
                  },
                  {
                    id: 'wamid.2',
                    from: '201009998887',
                    timestamp: '1764710405',
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: { id: 'rem_confirm:apt-1', title: 'تأكيد' },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const all = whatsappAdapter.receiveAll(payload);
    expect(all).toHaveLength(2);
    expect(all[0]).toMatchObject({
      externalMessageId: 'wamid.1',
      senderName: 'Ahmed',
      text: 'عايز احجز بكرة',
    });
    expect(all[1]).toMatchObject({
      externalMessageId: 'wamid.2',
      senderName: 'Sara',
      callbackData: 'rem_confirm:apt-1',
    });
    expect(whatsappAdapter.receive(payload)?.externalMessageId).toBe('wamid.1');
  });

  it('extracts WhatsApp delivery status receipts including failure diagnostics', () => {
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  { id: 'wamid.sent', status: 'delivered', recipient_id: '201001112223' },
                  { id: 'wamid.read', status: 'read', recipient_id: '201001112223' },
                  {
                    id: 'wamid.fail',
                    status: 'failed',
                    recipient_id: '201009998887',
                    errors: [{ code: 131026, title: 'Message Undeliverable', message: 'Incognito number' }],
                  },
                  { id: 'wamid.ignored', status: 'warning' },
                ],
              },
            },
          ],
        },
      ],
    };

    const statuses = whatsappAdapter.extractStatuses(payload);
    expect(statuses).toHaveLength(3);
    expect(statuses[0]).toMatchObject({ externalMessageId: 'wamid.sent', status: 'delivered' });
    expect(statuses[1]).toMatchObject({ externalMessageId: 'wamid.read', status: 'read' });
    expect(statuses[2]).toMatchObject({
      externalMessageId: 'wamid.fail',
      status: 'failed',
      errorDetail: '131026: Message Undeliverable: Incognito number',
    });
  });

  it('verifies Meta webhook challenge using constant-time token comparison', () => {
    const okParams = new URLSearchParams({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'secret-token-123',
      'hub.challenge': 'challenge-xyz',
    });
    expect(whatsappAdapter.verifyChallenge(okParams, 'secret-token-123')).toBe('challenge-xyz');
    expect(whatsappAdapter.verifyChallenge(okParams, 'wrong-token-123')).toBeNull();
    expect(whatsappAdapter.verifyChallenge(okParams, 'short')).toBeNull();
  });

  it('computes exponential backoff intervals and classifies retryable vs permanent errors', () => {
    expect(computeNextOutboxDelayMs(1)).toBe(60_000);
    expect(computeNextOutboxDelayMs(2)).toBe(300_000);
    expect(computeNextOutboxDelayMs(3)).toBe(900_000);
    expect(computeNextOutboxDelayMs(4)).toBe(3_600_000);
    expect(computeNextOutboxDelayMs(8)).toBe(3_600_000);

    expect(isRetryableChannelError('WhatsApp HTTP 429: Rate limit')).toBe(true);
    expect(isRetryableChannelError('Telegram HTTP 502: Bad Gateway')).toBe(true);
    expect(isRetryableChannelError('fetch failed: ETIMEDOUT')).toBe(true);

    expect(isRetryableChannelError('WhatsApp HTTP 400: Invalid parameter')).toBe(false);
    expect(isRetryableChannelError('WhatsApp HTTP 401: Unauthorized')).toBe(false);
    expect(isRetryableChannelError('Invalid WhatsApp Cloud API credentials format')).toBe(false);
  });

  it('enforces monotonic notification delivery status upgrades', () => {
    expect(shouldUpgradeDeliveryStatus('queued', 'sent')).toBe(true);
    expect(shouldUpgradeDeliveryStatus('sent', 'delivered')).toBe(true);
    expect(shouldUpgradeDeliveryStatus('delivered', 'read')).toBe(true);
    expect(shouldUpgradeDeliveryStatus('sent', 'failed')).toBe(true);

    expect(shouldUpgradeDeliveryStatus('read', 'delivered')).toBe(false);
    expect(shouldUpgradeDeliveryStatus('delivered', 'sent')).toBe(false);
    expect(shouldUpgradeDeliveryStatus('read', 'failed')).toBe(false);
    expect(shouldUpgradeDeliveryStatus('delivered', 'failed')).toBe(false);
  });
});

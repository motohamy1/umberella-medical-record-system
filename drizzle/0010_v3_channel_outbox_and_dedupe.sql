-- V3 Channel Outbox Queue, Delivery Status Tracking & Inbound Webhook Deduplication

-- 1. Remove any historical duplicate inbound bot_messages (keep oldest) before creating unique index
DELETE FROM bot_messages
WHERE id IN (
  SELECT id FROM (
    SELECT id,
           ROW_NUMBER() OVER (
             PARTITION BY org_id, external_message_id
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM bot_messages
    WHERE direction = 'inbound' AND external_message_id IS NOT NULL
  ) ranked
  WHERE ranked.rn > 1
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_bot_messages_inbound_ext
  ON bot_messages(org_id, external_message_id)
  WHERE direction = 'inbound' AND external_message_id IS NOT NULL;

-- 2. Upgrade notification_logs for real delivery tracking (skipped/queued/sent/delivered/read/failed)
ALTER TABLE notification_logs DROP CONSTRAINT IF EXISTS notification_logs_delivery_status_check;

ALTER TABLE notification_logs
  ADD CONSTRAINT notification_logs_delivery_status_check
  CHECK (delivery_status IN ('queued', 'sent', 'delivered', 'read', 'failed', 'skipped'));

ALTER TABLE notification_logs
  ADD COLUMN IF NOT EXISTS external_message_id TEXT,
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_notification_logs_ext_msg
  ON notification_logs(org_id, external_message_id)
  WHERE external_message_id IS NOT NULL;

-- 3. Durable outbound retry queue for WhatsApp & Telegram
CREATE TABLE IF NOT EXISTS channel_outbox (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    notification_log_id TEXT REFERENCES notification_logs(id) ON DELETE SET NULL,
    channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'telegram')),
    recipient TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'dead_letter')),
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_error TEXT,
    external_message_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_channel_outbox_due
  ON channel_outbox(status, next_attempt_at ASC)
  WHERE status IN ('pending', 'failed');

CREATE INDEX IF NOT EXISTS idx_channel_outbox_org
  ON channel_outbox(org_id, created_at DESC);

ALTER TABLE channel_outbox ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON channel_outbox;
CREATE POLICY tenant_isolation_policy ON channel_outbox
  FOR ALL
  USING (
      org_id = NULLIF(current_setting('app.current_org_id', true), '')
  )
  WITH CHECK (
      org_id = NULLIF(current_setting('app.current_org_id', true), '')
  );

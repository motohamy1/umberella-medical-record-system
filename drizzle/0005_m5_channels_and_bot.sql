-- M5 Channel Adapter Layer, Telegram Bot Conversations & No-Login Patient Status Link

-- 1. Add status_token on appointments for lightweight no-login patient status link (/status/[token])
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS status_token TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_status_token
  ON appointments(status_token)
  WHERE status_token IS NOT NULL;

-- 2. Channel accounts per organization (Telegram, WhatsApp Cloud API, future SMS)
CREATE TABLE IF NOT EXISTS channel_accounts (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('telegram', 'whatsapp', 'sms')),
    display_name TEXT NOT NULL,
    external_id TEXT NOT NULL,
    credentials_ref TEXT NOT NULL,
    webhook_secret TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, channel, external_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_accounts_org ON channel_accounts(org_id);

-- 3. Bot conversations (tracks bot vs human handoff + multi-turn booking context)
CREATE TABLE IF NOT EXISTS bot_conversations (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('telegram', 'whatsapp', 'sms', 'simulator')),
    external_chat_id TEXT NOT NULL,
    contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
    contact_name TEXT,
    contact_phone TEXT,
    state TEXT NOT NULL DEFAULT 'bot' CHECK (state IN ('bot', 'handed_off', 'closed')),
    handoff_reason TEXT,
    context JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, channel, external_chat_id)
);

CREATE INDEX IF NOT EXISTS idx_bot_conversations_inbox
  ON bot_conversations(org_id, state, last_message_at DESC);

-- 4. Bot messages (inbound & outbound audit trail)
CREATE TABLE IF NOT EXISTS bot_messages (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL REFERENCES bot_conversations(id) ON DELETE CASCADE,
    direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
    sender_type TEXT NOT NULL CHECK (sender_type IN ('contact', 'bot', 'staff', 'doctor')),
    text TEXT NOT NULL,
    buttons JSONB NOT NULL DEFAULT '[]'::jsonb,
    external_message_id TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bot_messages_conv
  ON bot_messages(conversation_id, created_at ASC);

-- 5. Enable RLS on all M5 tenant-scoped tables
DO $$
DECLARE
    t text;
    tables text[] := ARRAY['channel_accounts', 'bot_conversations', 'bot_messages'];
BEGIN
    FOREACH t IN ARRAY tables LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', t);
        EXECUTE format('
            CREATE POLICY tenant_isolation_policy ON %I
            FOR ALL
            USING (
                org_id = NULLIF(current_setting(''app.current_org_id'', true), '''')
            )
            WITH CHECK (
                org_id = NULLIF(current_setting(''app.current_org_id'', true), '''')
            )
        ', t);
    END LOOP;
END $$;

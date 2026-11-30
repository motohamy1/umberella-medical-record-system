-- M6 Disruptions, Data-Driven Rules Engine, Pending Approvals & Notification Audit Logs

-- 1. Data-driven rules (event -> condition -> action), editable per clinic
CREATE TABLE IF NOT EXISTS rules (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    event TEXT NOT NULL CHECK (event IN (
      'booking_created', 'booking_cancelled', 'day_started', 'delay_reported',
      'no_show', 'visit_completed', 'day_ended', 'reminder_due'
    )),
    label_ar TEXT NOT NULL,
    label_en TEXT NOT NULL,
    condition JSONB NOT NULL DEFAULT '{}'::jsonb,
    action JSONB NOT NULL DEFAULT '{}'::jsonb,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, key)
);

CREATE INDEX IF NOT EXISTS idx_rules_org_event ON rules(org_id, event) WHERE enabled = TRUE;

-- 2. Pending actions awaiting human approval (autonomy level 1, exceptions, cancel day)
CREATE TABLE IF NOT EXISTS pending_actions (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    action_type TEXT NOT NULL CHECK (action_type IN (
      'approve_booking', 'cancel_day', 'bulk_reschedule', 'urgent_overbook'
    )),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
    summary_ar TEXT NOT NULL,
    summary_en TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    requested_by TEXT NOT NULL,
    decided_by TEXT,
    decided_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pending_actions_org_status
  ON pending_actions(org_id, status, created_at DESC);

-- 3. Outbound notification audit log (delay alerts, bulk reschedule offers, reminders)
CREATE TABLE IF NOT EXISTS notification_logs (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
    contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
    channel TEXT NOT NULL,
    recipient TEXT NOT NULL,
    message_text TEXT NOT NULL,
    reason TEXT NOT NULL,
    delivery_status TEXT NOT NULL DEFAULT 'queued' CHECK (delivery_status IN ('queued', 'sent', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_logs_org ON notification_logs(org_id, created_at DESC);

-- 4. Enable RLS on all M6 tenant-scoped tables
DO $$
DECLARE
    t text;
    tables text[] := ARRAY['rules', 'pending_actions', 'notification_logs'];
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

-- V3 Team Invitations, Flexible Follow-Up Pricing, Dynamic Queue Notifications & Privacy Controls

CREATE TABLE IF NOT EXISTS staff_invitations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  invitee_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  role TEXT NOT NULL,
  branch_scope_ids TEXT[],
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  invited_by TEXT NOT NULL,
  accepted_by TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_invitations_org_status
  ON staff_invitations(org_id, status);

ALTER TABLE automation_settings
  ADD COLUMN IF NOT EXISTS followup_policy_mode TEXT NOT NULL DEFAULT 'custom_price',
  ADD COLUMN IF NOT EXISTS followup_price_egp INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reminder_24h_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS reminder_2h_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS queue_two_ahead_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS queue_next_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS staff_mobile_brief_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS staff_end_of_shift_digest_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS secretary_can_view_clinical BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS bot_welcome_ar TEXT,
  ADD COLUMN IF NOT EXISTS bot_welcome_en TEXT;

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS patient_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminder_24h_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminder_2h_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS two_ahead_notified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_turn_notified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS dependent_name TEXT,
  ADD COLUMN IF NOT EXISTS dependent_relation TEXT,
  ADD COLUMN IF NOT EXISTS chief_complaint TEXT;

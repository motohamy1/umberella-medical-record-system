-- M1 Cleanup, Storage Migration, Staff-Only Auth, and Complete RLS Policies

-- 1. Remove patient role from memberships and drop patients.user_id
DELETE FROM memberships WHERE role = 'patient';
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_role_check;
ALTER TABLE memberships
  ADD CONSTRAINT memberships_role_check
  CHECK (role IN ('owner', 'admin', 'doctor', 'secretary', 'nurse', 'receptionist'));

ALTER TABLE patients DROP COLUMN IF EXISTS user_id;

-- 2. Remove payment_status from clinic_day_blocks (fee_egp remains informational only)
ALTER TABLE clinic_day_blocks DROP COLUMN IF EXISTS payment_status;

-- 3. Replace local .data/ocr_sessions.json with Postgres table
CREATE TABLE IF NOT EXISTS ocr_sessions (
    session_id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    ready BOOLEAN NOT NULL DEFAULT FALSE,
    storage_key TEXT,
    image_data_uri TEXT,
    file_name TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ocr_sessions_updated_at ON ocr_sessions(updated_at);

-- 4. Replace local .data/store.json compliance storage with Postgres tables
CREATE TABLE IF NOT EXISTS compliance_consents (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    patient_id TEXT NOT NULL,
    purpose TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('granted', 'revoked', 'pending')),
    legal_basis TEXT NOT NULL,
    granted_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    notes TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(org_id, patient_id, purpose)
);

CREATE TABLE IF NOT EXISTS compliance_audit_logs (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor_id TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    patient_id TEXT,
    details TEXT NOT NULL,
    metadata JSONB,
    prev_hash TEXT NOT NULL,
    hash TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_compliance_audit_org_ts ON compliance_audit_logs(org_id, timestamp DESC);

-- 5. Enable RLS & define policies for previously unprotected core + new tables
ALTER TABLE ocr_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE compliance_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE compliance_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_self_policy ON organizations;
CREATE POLICY org_self_policy ON organizations
  FOR ALL
  USING (id = NULLIF(current_setting('app.current_org_id', true), ''))
  WITH CHECK (id = NULLIF(current_setting('app.current_org_id', true), ''));

DO $$
DECLARE
    t text;
    tables text[] := ARRAY[
        'memberships', 'invites', 'ocr_sessions',
        'compliance_consents', 'compliance_audit_logs'
    ];
BEGIN
    FOREACH t IN ARRAY tables LOOP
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

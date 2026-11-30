-- M4 Self-Serve Onboarding & 7-Day Free Trial

CREATE TABLE IF NOT EXISTS onboarding_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    org_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
    mode TEXT NOT NULL DEFAULT 'guided' CHECK (mode IN ('guided', 'conversational')),
    step TEXT NOT NULL DEFAULT 'specialty',
    draft_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
    transcript JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_sandbox BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sandbox', 'published')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_onboarding_sessions_user
  ON onboarding_sessions(user_id, updated_at DESC);

ALTER TABLE onboarding_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS onboarding_user_or_org_policy ON onboarding_sessions;
CREATE POLICY onboarding_user_or_org_policy ON onboarding_sessions
  FOR ALL
  USING (
    user_id = NULLIF(current_setting('app.current_user_id', true), '')
    OR org_id = NULLIF(current_setting('app.current_org_id', true), '')
  )
  WITH CHECK (
    user_id = NULLIF(current_setting('app.current_user_id', true), '')
    OR org_id = NULLIF(current_setting('app.current_org_id', true), '')
  );

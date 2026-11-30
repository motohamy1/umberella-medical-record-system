-- M2 Configuration Layer, Specialty Templates, and Tenant RLS

-- 1. Extend organizations with v2 clinic shape, 7-day trial, locale, and timezone
ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'solo'
    CHECK (type IN ('solo', 'multi_branch', 'center')),
  ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  ADD COLUMN IF NOT EXISTS default_locale TEXT NOT NULL DEFAULT 'ar'
    CHECK (default_locale IN ('ar', 'en')),
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Africa/Cairo',
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;

-- 2. Extend memberships with optional branch scope (NULL = all branches)
ALTER TABLE memberships
  ADD COLUMN IF NOT EXISTS branch_scope_ids TEXT[];

-- 3. Global data-driven specialties & specialty templates (never hardcoded in app logic)
CREATE TABLE IF NOT EXISTS specialties (
    id TEXT PRIMARY KEY,
    key TEXT UNIQUE NOT NULL,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'stethoscope',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS specialty_templates (
    id TEXT PRIMARY KEY,
    specialty_id TEXT NOT NULL UNIQUE REFERENCES specialties(id) ON DELETE CASCADE,
    default_visit_types JSONB NOT NULL DEFAULT '[]'::jsonb,
    default_booking_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
    default_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
    default_custom_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Tenant-scoped branches
CREATE TABLE IF NOT EXISTS branches (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    area TEXT,
    address TEXT,
    map_url TEXT,
    phone TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_branches_org ON branches(org_id);

-- 5. Tenant-scoped providers (doctors / practitioners)
CREATE TABLE IF NOT EXISTS providers (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id TEXT,
    display_name_ar TEXT NOT NULL,
    display_name_en TEXT NOT NULL,
    specialty_id TEXT REFERENCES specialties(id) ON DELETE SET NULL,
    languages TEXT[] NOT NULL DEFAULT ARRAY['ar', 'en'],
    phone TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_providers_org ON providers(org_id);

-- 6. Provider <-> Branch mapping
CREATE TABLE IF NOT EXISTS provider_branches (
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (provider_id, branch_id)
);

CREATE INDEX IF NOT EXISTS idx_provider_branches_org ON provider_branches(org_id);

-- 7. Visit types (price_egp is informational only — no payment processing)
CREATE TABLE IF NOT EXISTS visit_types (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider_id TEXT REFERENCES providers(id) ON DELETE CASCADE,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    duration_min INTEGER NOT NULL DEFAULT 15 CHECK (duration_min >= 5 AND duration_min <= 240),
    price_egp INTEGER NOT NULL DEFAULT 0 CHECK (price_egp >= 0),
    color TEXT NOT NULL DEFAULT '#0F6B6E',
    requires_prior_visit BOOLEAN NOT NULL DEFAULT FALSE,
    bookable_by_bot BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_visit_types_org ON visit_types(org_id);

-- 8. Working hours per provider + branch + weekday (0=Sun .. 6=Sat)
CREATE TABLE IF NOT EXISTS working_hours (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    weekday INTEGER NOT NULL CHECK (weekday >= 0 AND weekday <= 6),
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    booking_mode TEXT NOT NULL DEFAULT 'slots'
      CHECK (booking_mode IN ('slots', 'queue', 'hybrid', 'waves')),
    capacity INTEGER CHECK (capacity IS NULL OR capacity > 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_working_hours_lookup
  ON working_hours(org_id, provider_id, branch_id, weekday);

-- 9. Schedule exceptions (off days, reduced hours, extra sessions)
CREATE TABLE IF NOT EXISTS schedule_exceptions (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider_id TEXT REFERENCES providers(id) ON DELETE CASCADE,
    branch_id TEXT REFERENCES branches(id) ON DELETE CASCADE,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    exception_type TEXT NOT NULL CHECK (exception_type IN ('off', 'reduced_hours', 'extra_session')),
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_schedule_exceptions_org_range
  ON schedule_exceptions(org_id, starts_at, ends_at);

-- 10. Scoped booking rules (JSON validated by Zod)
CREATE TABLE IF NOT EXISTS booking_rules (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    scope_type TEXT NOT NULL CHECK (scope_type IN ('org', 'provider', 'branch')),
    scope_id TEXT NOT NULL,
    rules JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(org_id, scope_type, scope_id)
);

-- 11. Automation settings (bot autonomy level, reminder defaults, delay notifications)
CREATE TABLE IF NOT EXISTS automation_settings (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
    bot_autonomy_level INTEGER NOT NULL DEFAULT 2 CHECK (bot_autonomy_level IN (1, 2, 3)),
    reminders_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    reminder_hours_before INTEGER NOT NULL DEFAULT 24 CHECK (reminder_hours_before >= 1 AND reminder_hours_before <= 168),
    notify_on_delay BOOLEAN NOT NULL DEFAULT TRUE,
    delay_threshold_min INTEGER NOT NULL DEFAULT 20 CHECK (delay_threshold_min >= 5 AND delay_threshold_min <= 180),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Custom fields (JSON Schema per entity & scope)
CREATE TABLE IF NOT EXISTS custom_fields (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    entity TEXT NOT NULL CHECK (entity IN ('contact', 'patient', 'appointment')),
    field_key TEXT NOT NULL,
    label_ar TEXT NOT NULL,
    label_en TEXT NOT NULL,
    schema JSONB NOT NULL DEFAULT '{}'::jsonb,
    scope_type TEXT NOT NULL DEFAULT 'org' CHECK (scope_type IN ('org', 'provider', 'branch')),
    scope_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(org_id, entity, field_key, scope_type, scope_id)
);

-- 13. Enable RLS & tenant isolation policies on all M2 tenant-scoped tables
DO $$
DECLARE
    t text;
    tables text[] := ARRAY[
        'branches', 'providers', 'provider_branches', 'visit_types',
        'working_hours', 'schedule_exceptions', 'booking_rules',
        'automation_settings', 'custom_fields'
    ];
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

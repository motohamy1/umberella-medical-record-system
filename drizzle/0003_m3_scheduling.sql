-- M3 Scheduling Engine: contacts, v2 appointments, event history, day sessions, concurrency guards

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. Contacts: created by a booking (secretary / bot / link). NOT a patient file.
CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    phone TEXT NOT NULL,
    name TEXT NOT NULL,
    channel_ids JSONB NOT NULL DEFAULT '{}'::jsonb,
    patient_id TEXT REFERENCES patients(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, phone)
);

CREATE INDEX IF NOT EXISTS idx_contacts_org_phone ON contacts(org_id, phone);

-- 2. Upgrade existing appointments table in place (legacy columns stay nullable for the old EHR schedule)
ALTER TABLE appointments ALTER COLUMN patient_id DROP NOT NULL;
ALTER TABLE appointments ALTER COLUMN patient_name DROP NOT NULL;
ALTER TABLE appointments ALTER COLUMN scheduled_time DROP NOT NULL;
ALTER TABLE appointments ALTER COLUMN visit_type DROP NOT NULL;
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_status_check;

UPDATE appointments SET status = 'booked' WHERE status = 'scheduled';
UPDATE appointments SET status = 'in_visit' WHERE status = 'in-progress';

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS branch_id TEXT REFERENCES branches(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS provider_id TEXT REFERENCES providers(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS visit_type_id TEXT REFERENCES visit_types(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS booking_mode TEXT CHECK (booking_mode IN ('slots', 'queue', 'hybrid', 'waves')),
  ADD COLUMN IF NOT EXISTS session_date TEXT,
  ADD COLUMN IF NOT EXISTS start_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS end_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS duration_min INTEGER,
  ADD COLUMN IF NOT EXISTS queue_number INTEGER,
  ADD COLUMN IF NOT EXISTS is_urgent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'secretary'
    CHECK (source IN ('secretary', 'bot', 'telegram', 'whatsapp', 'link', 'rule')),
  ADD COLUMN IF NOT EXISTS created_by_actor TEXT,
  ADD COLUMN IF NOT EXISTS confirmation_state TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (confirmation_state IN ('confirmed', 'pending_approval')),
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE appointments
  ADD CONSTRAINT appointments_status_check
  CHECK (status IN ('booked', 'arrived', 'waiting', 'in_visit', 'completed', 'no_show', 'cancelled'));

CREATE INDEX IF NOT EXISTS idx_appointments_board
  ON appointments(org_id, branch_id, session_date, start_at);

CREATE INDEX IF NOT EXISTS idx_appointments_provider_day
  ON appointments(provider_id, session_date)
  WHERE status NOT IN ('cancelled', 'no_show');

-- 3. Hard concurrency guard: a provider can never hold two overlapping slot-mode appointments.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'appointments_no_slot_overlap'
    ) THEN
        ALTER TABLE appointments
          ADD CONSTRAINT appointments_no_slot_overlap
          EXCLUDE USING gist (
            provider_id WITH =,
            tstzrange(start_at, end_at) WITH &&
          )
          WHERE (booking_mode IN ('slots', 'hybrid') AND status NOT IN ('cancelled', 'no_show'));
    END IF;
END $$;

-- 4. Queue numbers are unique per provider + branch + day.
CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_queue_number
  ON appointments(provider_id, branch_id, session_date, queue_number)
  WHERE queue_number IS NOT NULL AND status NOT IN ('cancelled');

-- 5. Full history of every change (who / what / why) — enables undo.
CREATE TABLE IF NOT EXISTS appointment_events (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    from_status TEXT,
    to_status TEXT,
    actor TEXT NOT NULL,
    reason TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_appointment_events_appt ON appointment_events(appointment_id, created_at);

-- 6. Day sessions: provider + branch + date state and live delay.
CREATE TABLE IF NOT EXISTS day_sessions (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    session_date TEXT NOT NULL,
    planned_start TIMESTAMPTZ,
    actual_start TIMESTAMPTZ,
    delay_min INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'not_started'
      CHECK (state IN ('not_started', 'running', 'paused', 'finished', 'cancelled')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (provider_id, branch_id, session_date)
);

-- 7. RLS for new tenant-scoped tables (appointments already has a tenant policy).
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE day_sessions ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    t text;
    tables text[] := ARRAY['contacts', 'appointment_events', 'day_sessions'];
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

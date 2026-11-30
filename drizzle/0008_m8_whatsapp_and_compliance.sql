-- M8 WhatsApp Cloud API, Egypt PDPL 151/2020 Bot Consent & Deletion Support

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS pdpl_consent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pdpl_consent_channel TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_contacts_active
  ON contacts(org_id, phone)
  WHERE deleted_at IS NULL;

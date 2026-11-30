-- M7 Contact -> Patient File Flow, Cost-Controlled Reminders & Insights Support

-- 1. Track single reminder delivery per appointment (cost control: 1 reminder default)
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_appointments_reminders_due
  ON appointments(org_id, status, start_at)
  WHERE reminder_sent_at IS NULL AND status = 'booked';

-- 2. Track whether staff dismissed the post-visit "Create Patient File?" prompt
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS file_prompt_dismissed_at TIMESTAMPTZ;

ALTER TABLE email_inbound_log DROP COLUMN IF EXISTS handled_action;
ALTER TABLE email_inbound_log DROP COLUMN IF EXISTS handled_by;
ALTER TABLE email_inbound_log DROP COLUMN IF EXISTS handled_at;

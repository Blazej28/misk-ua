-- Dokumenty z maila: treść maila i lista załączników do „Podglądu” przy mailu (Moje dokumenty → „Przekazywanie dokumentów z maila”)
ALTER TABLE email_inbound_log ADD COLUMN IF NOT EXISTS body_text text;
ALTER TABLE email_inbound_log ADD COLUMN IF NOT EXISTS attachment_list jsonb;

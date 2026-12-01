-- 116: Dokumenty z maila „do obróbki”: kto i jak załatwił mail (dodano do kosztów / odpowiedziano / odrzucono / załatwione).
-- Mail bez handled_at ma w Moich dokumentach czerwone oznaczenie „do obróbki”.
ALTER TABLE email_inbound_log ADD COLUMN IF NOT EXISTS handled_at timestamptz;
ALTER TABLE email_inbound_log ADD COLUMN IF NOT EXISTS handled_by text;
ALTER TABLE email_inbound_log ADD COLUMN IF NOT EXISTS handled_action text;

-- Cofnięcie 106: usuwa zapis odpowiedzi na maile odebrane na adres firmy.
ALTER TABLE public.email_inbound_log
  DROP COLUMN IF EXISTS message_id,
  DROP COLUMN IF EXISTS replied_at,
  DROP COLUMN IF EXISTS replied_by,
  DROP COLUMN IF EXISTS reply_text;

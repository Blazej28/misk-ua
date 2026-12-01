-- 106: „Odpowiedz” przy mailu odebranym na adres firmy (Faktury → Zakupy → „Przekazywanie faktur z maila”).
-- message_id = nagłówek Message-ID odebranego maila (odpowiedź trafia do tego samego wątku u nadawcy).
ALTER TABLE public.email_inbound_log
  ADD COLUMN IF NOT EXISTS message_id text,
  ADD COLUMN IF NOT EXISTS replied_at timestamptz,
  ADD COLUMN IF NOT EXISTS replied_by text,
  ADD COLUMN IF NOT EXISTS reply_text text;

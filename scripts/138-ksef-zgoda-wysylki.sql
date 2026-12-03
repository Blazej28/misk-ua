-- 138: KSeF – tymczasowa zgoda na wysyłkę tokenem firmy.
--  Gdy firma ma „Wysyłka tylko własnym tokenem”, właściciel / administrator może w pilnej sytuacji pozwolić wybranej
--  osobie bez własnego tokena wysyłać faktury tokenem firmy przez określony czas. Wiersz zostaje jako historia
--  (kto dał, komu, do kiedy, kto cofnął, ile razy użyto).
CREATE TABLE IF NOT EXISTS public.ksef_send_passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  user_name text,
  granted_by text,
  granted_by_name text,
  reason text,
  valid_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by_name text,
  used_count integer NOT NULL DEFAULT 0,
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS ksef_send_passes_company_user_idx ON public.ksef_send_passes (company_id, user_id, valid_until);
-- tylko serwer (service role); bez polityk dla klientów
ALTER TABLE public.ksef_send_passes ENABLE ROW LEVEL SECURITY;

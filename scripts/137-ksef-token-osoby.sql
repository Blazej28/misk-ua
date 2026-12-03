-- 137: KSeF – własny token każdej osoby w firmie i ustawienie „Wysyłka tylko własnym tokenem”.
--  kind = 'user_token': token KSeF wygenerowany przez konkretną osobę (jej PESEL / NIP jako autor w KSeF)
--                       w kontekście NIP firmy; company_id + user_id. Służy do WYSYŁKI faktur, gdy wysyła ta osoba.
--  companies.ksef_send_own_token_only: gdy true, wysyłka do KSeF tylko własnym tokenem osoby (albo certyfikatem
--                       księgowej, gdy wysyła ona sama); bez tego czerwony komunikat.
ALTER TABLE public.ksef_credentials DROP CONSTRAINT IF EXISTS ksef_credentials_kind_check;
ALTER TABLE public.ksef_credentials
  ADD CONSTRAINT ksef_credentials_kind_check CHECK (kind IN ('company_token', 'accountant_cert', 'user_token'));
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS ksef_send_own_token_only boolean NOT NULL DEFAULT false;

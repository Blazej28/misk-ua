-- Cofnięcie 137. UWAGA: usuwa zapisane tokeny osób (kind = 'user_token'), bo stary warunek ich nie dopuszcza.
DELETE FROM public.ksef_credentials WHERE kind = 'user_token';
ALTER TABLE public.ksef_credentials DROP CONSTRAINT IF EXISTS ksef_credentials_kind_check;
ALTER TABLE public.ksef_credentials
  ADD CONSTRAINT ksef_credentials_kind_check CHECK (kind IN ('company_token', 'accountant_cert'));
ALTER TABLE public.companies DROP COLUMN IF EXISTS ksef_send_own_token_only;

-- 246 (UA, baza misk-ua): poprawki średnich ryzyk z audytu bezpieczeństwa 10.12.2026.
--   1. users.sessions_valid_after – sesje (ciasteczka) wydane wcześniej przestają działać:
--      zmiana hasła, „Wyloguj inne urządzenia”, ustawienie hasła z kodu e-mail.
--   2. auth_email_codes – 6-cyfrowe kody e-mail (potwierdzenie adresu przy rejestracji, „Nie pamiętasz hasła?”);
--      tylko skróty adresu, IP i kodu.
--   3. phone_verifications – numer WhatsApp czeka na potwierdzenie wiadomością „KOD 123456” z tego telefonu.
-- Tabele tylko dla serwera (service_role). Można uruchomić wielokrotnie. Wycofanie: 246-sesje-kody-email-telefon-ROLLBACK.sql
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS sessions_valid_after timestamptz;
COMMENT ON COLUMN public.users.sessions_valid_after IS 'Sesje wydane przed tą chwilą są nieważne (zmiana hasła, „Wyloguj inne urządzenia”)';

CREATE TABLE IF NOT EXISTS public.auth_email_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose text NOT NULL CHECK (purpose IN ('register', 'reset')),
  email_hash text NOT NULL,
  ip_hash text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_email_codes_email_idx ON public.auth_email_codes (email_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS auth_email_codes_ip_idx ON public.auth_email_codes (ip_hash, created_at DESC);
ALTER TABLE public.auth_email_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_email_codes FROM anon, authenticated;
COMMENT ON TABLE public.auth_email_codes IS 'Kody e-mail: rejestracja i nowe hasło (tylko skróty, ważne 15 min)';

DO $$
DECLARE user_type text;
BEGIN
  SELECT data_type INTO user_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.phone_verifications (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id %1$s NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      phone text NOT NULL,
      code text NOT NULL,
      requested_by %1$s REFERENCES public.users(id) ON DELETE SET NULL,
      expires_at timestamptz NOT NULL,
      verified_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, COALESCE(user_type, 'text'));
END $$;
CREATE INDEX IF NOT EXISTS phone_verifications_phone_idx ON public.phone_verifications (phone, code);
CREATE INDEX IF NOT EXISTS phone_verifications_user_idx ON public.phone_verifications (user_id, created_at DESC);
ALTER TABLE public.phone_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.phone_verifications FROM anon, authenticated;
COMMENT ON TABLE public.phone_verifications IS 'Numer WhatsApp czekający na potwierdzenie „KOD 123456” z tego telefonu';

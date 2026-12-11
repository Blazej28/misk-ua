-- 253 (2026-12-11): Kalendarz Google – połączenie osoby z jej Kalendarzem Google (Integracje → „Kalendarz Google”)
--   calendar_connections: konto Google osoby (token odświeżania i dostępu tylko zaszyfrowane, klucz na serwerze),
--     booking_company_id + booking_auto: maile z systemu rezerwacji (np. Booksy) przekazane na adres MiSK tej firmy
--     wpisują się same do kalendarza tej osoby.
--   calendar_imported_events: wizyty wpisane z maili rezerwacji (żeby zmiana/odwołanie poprawiały to samo wydarzenie
--     i żeby ten sam mail nie dodał wizyty drugi raz).
--   Treści kalendarza nie są zapisywane w MiSK – aplikacja czyta je na bieżąco z Google.
--   Dostęp tylko z serwera (RLS bez polityk).
-- Można uruchomić wielokrotnie. Wycofanie: 253-kalendarz-google-ROLLBACK.sql
DO $$
DECLARE user_type text; company_type text;
BEGIN
  SELECT data_type INTO user_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';
  SELECT format_type(a.atttypid, a.atttypmod) INTO company_type
    FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.calendar_connections (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id %1$s NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      provider text NOT NULL DEFAULT 'google' CHECK (provider IN ('google')),
      email text,
      calendar_id text NOT NULL DEFAULT 'primary',
      secret_sealed text,
      access_sealed text,
      token_expires_at timestamptz,
      booking_company_id %2$s REFERENCES public.companies(id) ON DELETE SET NULL,
      booking_auto boolean NOT NULL DEFAULT true,
      last_error text,
      last_used_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, COALESCE(user_type, 'text'), COALESCE(company_type, 'uuid'));
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS calendar_connections_user_provider_uidx ON public.calendar_connections (user_id, provider);
CREATE INDEX IF NOT EXISTS idx_calendar_connections_booking ON public.calendar_connections (booking_company_id) WHERE booking_company_id IS NOT NULL;
ALTER TABLE public.calendar_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.calendar_connections FROM anon, authenticated;
COMMENT ON TABLE public.calendar_connections IS 'Kalendarz Google osób: tokeny zaszyfrowane; wydarzenia nie są przechowywane w MiSK';

CREATE TABLE IF NOT EXISTS public.calendar_imported_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.calendar_connections(id) ON DELETE CASCADE,
  source text NOT NULL,
  source_key text NOT NULL,
  google_event_id text,
  client_name text,
  title text,
  starts_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  email_log_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS calendar_imported_events_key_uidx ON public.calendar_imported_events (connection_id, source, source_key);
CREATE INDEX IF NOT EXISTS idx_calendar_imported_events_start ON public.calendar_imported_events (connection_id, starts_at);
ALTER TABLE public.calendar_imported_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.calendar_imported_events FROM anon, authenticated;
COMMENT ON TABLE public.calendar_imported_events IS 'Wizyty wpisane do Kalendarza Google z maili systemu rezerwacji (np. Booksy)';

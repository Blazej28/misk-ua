-- ============================================================
-- 186: Historia logowań (port PL 195; uruchamiać po sql/ua/000) użytkowników (Firma → Dostępy firmy → karta „Historia logowań”)
--   user_login_events – jedno logowanie = jeden wiersz: kiedy, urządzenie (np. „Komputer · Chrome”),
--   ostatnia aktywność (aplikacja otwarta i widoczna, odświeżane co ok. 2 min) i wylogowanie.
--   Czas sesji = (wylogowanie albo ostatnia aktywność) − logowanie.
-- Nie zapisujemy adresu IP ani haseł. Wpisy starsze niż 365 dni można usuwać.
-- RLS włączony, dostęp wyłącznie przez API z kluczem serwisowym.
-- Idempotentny. Wycofanie: 186-historia-logowan-ROLLBACK.sql
-- ============================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.user_login_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  logged_in_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  logged_out_at timestamptz,
  device text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_login_events_user ON public.user_login_events(user_id, logged_in_at DESC);

ALTER TABLE public.user_login_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_login_events FROM anon, authenticated;

COMMIT;

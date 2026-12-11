-- 239: dymek „Czy mogę Ci w czymś pomóc?” przy ikonie MiSKI (components/si-msk/miska-help-bubble.tsx)
--   Jeden wiersz na osobę: ile razy dymek się pokazał, kiedy ostatnio, przy którym logowaniu (sid sesji)
--   i czy osoba odpowiedziała („Rozpocznij czat” / „Nie, dziękuję”). Pierwsze 3 logowania, potem co 30 dni.
-- Nowa tabela, dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 239-miska-dymek-pomocy-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.miska_help_bubble (
  user_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  shown_count integer NOT NULL DEFAULT 0,
  last_shown_at timestamptz,
  last_login_key text,
  answered_at timestamptz,
  last_answer text CHECK (last_answer IN ('chat', 'dismiss')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.miska_help_bubble ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.miska_help_bubble FROM anon, authenticated;

COMMIT;

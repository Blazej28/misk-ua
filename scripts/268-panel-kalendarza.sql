-- 268: Panel kalendarza po prawej stronie: układ panelu osoby (miska_user_prefs.calendar_layout) i „zrobione” zadania (calendar_task_done).
-- Nowa kolumna i nowa tabela, dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 268-panel-kalendarza-ROLLBACK.sql
BEGIN;

ALTER TABLE public.miska_user_prefs ADD COLUMN IF NOT EXISTS calendar_layout jsonb;

CREATE TABLE IF NOT EXISTS public.calendar_task_done (
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  key text NOT NULL CHECK (char_length(key) BETWEEN 1 AND 200),
  day date NOT NULL,
  done_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
CREATE INDEX IF NOT EXISTS calendar_task_done_day_idx ON public.calendar_task_done (user_id, day);
-- dostęp tylko z serwera (service role); bez polityk = zwykli użytkownicy nic nie widzą
ALTER TABLE public.calendar_task_done ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.calendar_task_done FROM anon, authenticated;

COMMIT;

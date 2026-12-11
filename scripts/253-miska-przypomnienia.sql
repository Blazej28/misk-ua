-- 253: MiSKa etap 4: osobiste przypomnienia („przypomnij mi 18. o ZUS”), wysyłane przez cron /api/cron/miska-przypomnienia
-- Nowa tabela, dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 253-miska-przypomnienia-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.miska_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  company_id text NULL,
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 300),
  remind_at timestamptz NOT NULL,
  link text NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'cancelled')),
  channels jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz NULL,
  seen_at timestamptz NULL,
  cancelled_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS miska_reminders_due_idx ON public.miska_reminders (remind_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS miska_reminders_user_idx ON public.miska_reminders (user_id, status);
-- dostęp tylko z serwera (service role); bez polityk = zwykli użytkownicy nic nie widzą
ALTER TABLE public.miska_reminders ENABLE ROW LEVEL SECURITY;

COMMIT;

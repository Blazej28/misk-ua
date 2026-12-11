-- Etap 10 MiSKi: dziennik działań z „Cofnij”, pamięć preferencji i „pytaj przed każdą zmianą”.
BEGIN;
CREATE TABLE IF NOT EXISTS public.miska_action_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  company_id text,
  label text NOT NULL,
  undo jsonb,
  undone_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_miska_action_log_user ON public.miska_action_log (user_id, created_at DESC);
ALTER TABLE public.miska_action_log ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.miska_user_prefs ADD COLUMN IF NOT EXISTS memory jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.miska_user_prefs ADD COLUMN IF NOT EXISTS ask_first boolean NOT NULL DEFAULT false;
COMMIT;

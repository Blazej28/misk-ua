-- 254: MiSKa etap 5: poranny brief, nietypowe rzeczy („w porządku”), sugestie użytkowników dla superadmina.
-- Nowe tabele + kolumna kind w miska_reminders, dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 254-miska-brief-sugestie-ROLLBACK.sql
BEGIN;

ALTER TABLE public.miska_reminders ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'reminder';

CREATE TABLE IF NOT EXISTS public.miska_user_prefs (
  user_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  brief_enabled boolean NOT NULL DEFAULT false,
  brief_hour smallint NOT NULL DEFAULT 8 CHECK (brief_hour BETWEEN 5 AND 12),
  brief_company_id text,
  brief_last_sent_on date,
  feedback_asked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_miska_user_prefs_brief ON public.miska_user_prefs (brief_hour) WHERE brief_enabled;
ALTER TABLE public.miska_user_prefs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.miska_anomaly_dismissed (
  company_id text NOT NULL,
  key text NOT NULL,
  dismissed_by text,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, key)
);
ALTER TABLE public.miska_anomaly_dismissed ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.miska_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text REFERENCES public.users(id) ON DELETE SET NULL,
  company_id text,
  text text NOT NULL,
  quote text,
  kind text NOT NULL DEFAULT 'wish' CHECK (kind IN ('wish', 'need', 'problem', 'help')),
  source text NOT NULL DEFAULT 'context' CHECK (source IN ('context', 'asked')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'planned', 'done', 'rejected', 'withdrawn')),
  solution text,
  admin_note text,
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_miska_suggestions_created ON public.miska_suggestions (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_miska_suggestions_company ON public.miska_suggestions (company_id);
ALTER TABLE public.miska_suggestions ENABLE ROW LEVEL SECURITY;

COMMIT;

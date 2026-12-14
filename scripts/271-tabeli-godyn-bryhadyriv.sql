-- 271 (UA: Табелі годин від бригадирів; port PL 307): бригадир або керівник цеху вносить години
-- swojej grupy pracowników → zatwierdza (potwierdzenie zgodności, imię i nazwisko, czas) → wysyła do Kadr →
-- Kadry przyjmują (godziny trafiają do attendance_months) albo zwracają do poprawki. Historia każdego kroku.
--  * hr_work_groups: grupy (brygady) – brygadziści (users.id) i pracownicy (attendance_workers.id)
--  * hr_timesheets: lista godzin grupy za miesiąc (jedna na grupę i miesiąc)
--  * hr_timesheet_events: historia (zapis, zatwierdzenie, wycofanie, przyjęcie, zwrot)
-- Nowe tabele, dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 271-tabeli-godyn-bryhadyriv-ROLLBACK.sql
BEGIN;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.hr_work_groups (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
      leader_user_ids text[] NOT NULL DEFAULT '{}',
      worker_ids uuid[] NOT NULL DEFAULT '{}',
      active boolean NOT NULL DEFAULT true,
      created_by text NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.hr_timesheets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      group_id uuid NOT NULL REFERENCES public.hr_work_groups(id) ON DELETE CASCADE,
      period text NOT NULL CHECK (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
      status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'accepted', 'returned')),
      rows jsonb NOT NULL DEFAULT '[]'::jsonb,
      note text NULL CHECK (note IS NULL OR char_length(note) <= 1000),
      submitted_by text NULL,
      submitted_name text NULL,
      submitted_at timestamptz NULL,
      accepted_by text NULL,
      accepted_name text NULL,
      accepted_at timestamptz NULL,
      return_note text NULL,
      created_by text NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (group_id, period)
    )$f$, id_type);

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.hr_timesheet_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      timesheet_id uuid NOT NULL REFERENCES public.hr_timesheets(id) ON DELETE CASCADE,
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      action text NOT NULL CHECK (action IN ('saved', 'submitted', 'withdrawn', 'accepted', 'returned')),
      user_id text NULL,
      user_name text NULL,
      note text NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
END $$;

CREATE INDEX IF NOT EXISTS hr_work_groups_company_idx ON public.hr_work_groups (company_id);
CREATE INDEX IF NOT EXISTS hr_work_groups_leaders_idx ON public.hr_work_groups USING gin (leader_user_ids);
CREATE INDEX IF NOT EXISTS hr_timesheets_company_period_idx ON public.hr_timesheets (company_id, period);
CREATE INDEX IF NOT EXISTS hr_timesheet_events_sheet_idx ON public.hr_timesheet_events (timesheet_id, created_at);

-- dostęp tylko z serwera (service role); bez polityk = zwykli użytkownicy nic nie widzą
ALTER TABLE public.hr_work_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_timesheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_timesheet_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hr_work_groups FROM anon, authenticated;
REVOKE ALL ON public.hr_timesheets FROM anon, authenticated;
REVOKE ALL ON public.hr_timesheet_events FROM anon, authenticated;

COMMIT;

-- 270: Planowane nieobecności (UA: Заплановані відсутності) (prośba klientki): „nie ma mnie od 21.12 do 04.01” – informacja dla zespołu,
-- niezależna od urlopów i zwolnień w Kadrach (tabela absences). Widać ją w panelu kalendarza i na starcie,
-- MiSKa przypomina dzień wcześniej (reminder_ids = przypomnienia do odwołania przy usunięciu).
-- Nowa tabela, dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 270-planovani-vidsutnosti-ROLLBACK.sql
BEGIN;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.planned_absences (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      user_id text NULL REFERENCES public.users(id) ON DELETE SET NULL,
      person_name text NOT NULL CHECK (char_length(person_name) BETWEEN 1 AND 120),
      date_from date NOT NULL,
      date_to date NOT NULL,
      note text NULL CHECK (note IS NULL OR char_length(note) <= 500),
      source text NOT NULL DEFAULT 'form' CHECK (source IN ('form', 'miska', 'whatsapp')),
      reminder_ids uuid[] NOT NULL DEFAULT '{}',
      created_by text NULL REFERENCES public.users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CHECK (date_to >= date_from)
    )$f$, id_type);
END $$;

CREATE INDEX IF NOT EXISTS planned_absences_company_idx ON public.planned_absences (company_id, date_to);
-- dostęp tylko z serwera (service role); bez polityk = zwykli użytkownicy nic nie widzą
ALTER TABLE public.planned_absences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planned_absences FROM anon, authenticated;

COMMIT;

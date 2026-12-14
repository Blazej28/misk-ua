-- 280: Кадри → «Звірка виплат» (Rozliczenie wypłat) (prośba użytkownika 14.12): należne z list płac i rachunków ↔ przelewy do osób,
-- nadpłaty do zwrotu i niedopłaty. Dane z MiSK liczą się na bieżąco; tu zapisują się tylko:
--  * hr_payroll_recon_imports: wgrane wydruki рахунку 661 z programu księgowego (osoby z listami i wypłatami, jsonb)
--  * hr_payroll_recon_marks: co zrobiono z różnicą osoby („Wezwano do zwrotu”, „Potrącić z następnej wypłaty”, „Wyjaśnione”)
-- Dwie nowe tabele, dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 280-zvirka-vyplat-ROLLBACK.sql
BEGIN;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.hr_payroll_recon_imports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
      people jsonb NOT NULL DEFAULT '[]'::jsonb,
      row_count integer NOT NULL DEFAULT 0,
      date_from date NULL,
      date_to date NULL,
      created_by text NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.hr_payroll_recon_marks (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      source text NOT NULL CHECK (char_length(source) BETWEEN 1 AND 80),
      person_key text NOT NULL CHECK (char_length(person_key) BETWEEN 1 AND 200),
      status text NOT NULL CHECK (status IN ('demand_sent', 'deduct_next', 'settled')),
      amount numeric(14, 2) NULL,
      note text NULL CHECK (note IS NULL OR char_length(note) <= 1000),
      updated_by text NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
END $$;

CREATE INDEX IF NOT EXISTS hr_payroll_recon_imports_company_idx
  ON public.hr_payroll_recon_imports (company_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS hr_payroll_recon_marks_uq
  ON public.hr_payroll_recon_marks (company_id, source, person_key);

ALTER TABLE public.hr_payroll_recon_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_payroll_recon_marks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hr_payroll_recon_imports FROM anon, authenticated;
REVOKE ALL ON public.hr_payroll_recon_marks FROM anon, authenticated;

COMMIT;

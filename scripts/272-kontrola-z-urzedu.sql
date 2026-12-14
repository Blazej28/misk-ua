-- 272: Kontrola z urzędu (UA: Мої документи → вкладка «Перевірка від держоргану»): rodzaj kontroli (szablon), okres od–do,
-- pismo urzędu, stan pozycji listy dokumentów („nie dotyczy”, dołączone dokumenty, prośba do klienta).
-- Dokumenty nie są kopiowane – lista zbiera je z programu na bieżąco.
-- Nowa tabela, dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 272-kontrola-z-urzedu-ROLLBACK.sql
BEGIN;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.authority_inspections (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (char_length(kind) BETWEEN 1 AND 40),
      title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
      authority text NULL CHECK (authority IS NULL OR char_length(authority) <= 200),
      period_from date NOT NULL,
      period_to date NOT NULL,
      status text NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing', 'ready', 'closed')),
      deadline date NULL,
      notice_document_id uuid NULL REFERENCES public.documents(id) ON DELETE SET NULL,
      notice_summary text NULL CHECK (notice_summary IS NULL OR char_length(notice_summary) <= 2000),
      extra_items jsonb NOT NULL DEFAULT '[]'::jsonb,
      item_state jsonb NOT NULL DEFAULT '{}'::jsonb,
      source text NOT NULL DEFAULT 'form' CHECK (source IN ('form', 'notice', 'miska')),
      created_by text NULL REFERENCES public.users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (period_to >= period_from)
    )$f$, id_type);
END $$;

CREATE INDEX IF NOT EXISTS authority_inspections_company_idx ON public.authority_inspections (company_id, created_at DESC);
-- dostęp tylko z serwera (service role); bez polityk = zwykli użytkownicy nic nie widzą
ALTER TABLE public.authority_inspections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.authority_inspections FROM anon, authenticated;

COMMIT;

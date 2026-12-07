-- UA · baza misk-ua · migracja 185 · kontrola ciągłości numeracji faktur sprzedaży (port PL 185)
-- invoice_numbering_checks: historia kontroli (po imporcie z innego programu, wgranym pliku,
--   ręcznie) z wynikiem; finding_keys służy do powiadamiania tylko o NOWYCH lukach i duplikatach.
-- invoice_numbering_dismissed: pozycje oznaczone jako wyjaśnione (np. numer anulowany).
-- Dostęp tylko przez serwer (RLS bez polityk). Nic nie jest kasowane. Można uruchomić wielokrotnie.
-- Wycofanie: 185-kontrola-numeracji-faktur-ROLLBACK.sql
BEGIN;

DO $$
DECLARE company_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO company_type FROM pg_attribute a
  WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.invoice_numbering_checks (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %1$s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      trigger text NOT NULL DEFAULT 'manual' CHECK (trigger IN ('ksef', 'import', 'file', 'manual')),
      checked_at timestamptz NOT NULL DEFAULT now(),
      invoices integer NOT NULL DEFAULT 0,
      gap_count integer NOT NULL DEFAULT 0,
      duplicate_count integer NOT NULL DEFAULT 0,
      possible_count integer NOT NULL DEFAULT 0,
      finding_keys text[] NOT NULL DEFAULT '{}',
      new_keys text[] NOT NULL DEFAULT '{}',
      result jsonb NOT NULL DEFAULT '{}'::jsonb,
      notified_at timestamptz,
      created_by text
    )$f$, company_type);

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.invoice_numbering_dismissed (
      company_id %1$s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      item_key text NOT NULL,
      note text,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (company_id, item_key)
    )$f$, company_type);
END $$;

COMMENT ON TABLE public.invoice_numbering_checks IS 'Kontrola ciągłości numeracji faktur sprzedaży: luki, duplikaty, możliwe duplikaty po każdym imporcie.';
COMMENT ON TABLE public.invoice_numbering_dismissed IS 'Luki/duplikaty numeracji oznaczone jako wyjaśnione (nie wracają w kontroli ani powiadomieniach).';

CREATE INDEX IF NOT EXISTS invoice_numbering_checks_company_idx ON public.invoice_numbering_checks (company_id, checked_at DESC);

ALTER TABLE public.invoice_numbering_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_numbering_dismissed ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_numbering_checks FROM anon, authenticated;
REVOKE ALL ON public.invoice_numbering_dismissed FROM anon, authenticated;

COMMIT;

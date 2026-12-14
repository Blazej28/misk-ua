-- 271: Licencje firmy (UA: Ліцензії, дозволи) (licencja transportowa, oprogramowania, koncesje, zezwolenia, uprawnienia):
-- Moje dokumenty → zakładka „Licencje”. Plik to zwykły dokument (documents.document_type = 'license'),
-- tu są numer, wydawca, ważność i przypomnienia MiSKI 60/30/7 dni przed końcem (reminder_ids – do odwołania).
-- document_ids = wszystkie pliki licencji (także starsze wersje po odnowieniu).
-- Nowa tabela, dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 271-licenzii-firmy-ROLLBACK.sql
BEGIN;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.company_licenses (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
      license_type text NOT NULL DEFAULT 'other'
        CHECK (license_type IN ('transport', 'software', 'concession', 'permit', 'certificate', 'other')),
      number text NULL CHECK (number IS NULL OR char_length(number) <= 100),
      issuer text NULL CHECK (issuer IS NULL OR char_length(issuer) <= 200),
      valid_from date NULL,
      valid_until date NULL,
      notes text NULL CHECK (notes IS NULL OR char_length(notes) <= 1000),
      document_id uuid NULL REFERENCES public.documents(id) ON DELETE SET NULL,
      document_ids uuid[] NOT NULL DEFAULT '{}',
      reminder_ids uuid[] NOT NULL DEFAULT '{}',
      created_by text NULL REFERENCES public.users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from)
    )$f$, id_type);
END $$;

CREATE INDEX IF NOT EXISTS company_licenses_company_idx ON public.company_licenses (company_id, valid_until);
CREATE INDEX IF NOT EXISTS company_licenses_document_idx ON public.company_licenses (document_id);
-- dostęp tylko z serwera (service role); bez polityk = zwykli użytkownicy nic nie widzą
ALTER TABLE public.company_licenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_licenses FROM anon, authenticated;

COMMIT;

-- 025: import danych z innego programu do faktur (Fakturownia, fakturowo.pl, inFakt, wFirma…).
-- Nowe tabele, nie zmienia istniejących danych. Wycofanie: scripts/025-import-z-innego-programu-ROLLBACK.sql
--
-- archived_invoices    — faktury sprzedaży wystawione w poprzednim programie (np. sprzed KSeF).
--                        Tylko do wglądu i historii: nie są wysyłane do KSeF i nie wpływają na numerację.
-- invoice_contractors  — kontrahenci zaimportowani z pliku (podpowiadani przy wystawianiu faktury).
BEGIN;

CREATE TABLE IF NOT EXISTS public.archived_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'sale' CHECK (kind IN ('sale', 'purchase')),
  invoice_type TEXT NOT NULL DEFAULT 'VAT',
  number TEXT NOT NULL,
  issue_date DATE NOT NULL,
  sale_date DATE,
  due_date DATE,
  counterparty_name TEXT,
  counterparty_nip TEXT,
  counterparty_address TEXT,
  net_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  vat_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  gross_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'PLN',
  corrected_number TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_format TEXT NOT NULL,
  file_name TEXT,
  batch_id UUID,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_archived_invoices_number
  ON public.archived_invoices(company_id, kind, number, issue_date);
CREATE INDEX IF NOT EXISTS idx_archived_invoices_company
  ON public.archived_invoices(company_id, kind, issue_date DESC);

CREATE TABLE IF NOT EXISTS public.invoice_contractors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  nip TEXT,
  tax_id TEXT,
  address TEXT,
  postal_code TEXT,
  city TEXT,
  country TEXT NOT NULL DEFAULT 'PL',
  email TEXT,
  phone TEXT,
  source TEXT NOT NULL DEFAULT 'import',
  batch_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_contractors_nip
  ON public.invoice_contractors(company_id, nip) WHERE nip IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_contractors_name
  ON public.invoice_contractors(company_id, lower(name)) WHERE nip IS NULL;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['archived_invoices', 'invoice_contractors'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

COMMIT;

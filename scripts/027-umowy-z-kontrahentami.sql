-- 027: umowy z kontrahentami (PDF czytany przez AI) i rozpisanie potrąceń z płatności faktur
--  * project_contracts: umowa przypisana do projektu, warunki kaucji (krótko- i długoterminowej)
--    oraz potrącenia za koszty budowy (media, zaplecze…) w formie listy jsonb
--  * invoice_deductions: rozpisanie niedopłaty faktury sprzedaży wg umowy
--    (kaucje zasilają retention_amount faktury, koszty są wpłatą-kompensatą w sales_invoice_payments)
-- Tylko dodaje tabele, nie zmienia istniejących danych. Wycofanie: scripts/027-umowy-z-kontrahentami-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.project_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  counterparty_name text,
  counterparty_nip text,
  contract_number text,
  contract_date date,
  subject text,
  contract_value numeric(15,2),
  file_name text,
  storage_path text,
  mime_type text,
  size_bytes bigint,
  ai_status text NOT NULL DEFAULT 'none' CHECK (ai_status IN ('none','ok','to_verify','failed')),
  ai_note text,
  ai_read_at timestamptz,
  retention_base text NOT NULL DEFAULT 'gross' CHECK (retention_base IN ('gross','net')),
  retention_short_percent numeric(5,2) CHECK (retention_short_percent IS NULL OR (retention_short_percent >= 0 AND retention_short_percent <= 100)),
  retention_short_days int CHECK (retention_short_days IS NULL OR retention_short_days >= 0),
  retention_short_text text,
  retention_short_due_date date,
  short_reminder_sent_at timestamptz,
  retention_long_percent numeric(5,2) CHECK (retention_long_percent IS NULL OR (retention_long_percent >= 0 AND retention_long_percent <= 100)),
  retention_long_months int CHECK (retention_long_months IS NULL OR retention_long_months >= 0),
  retention_long_text text,
  deductions jsonb NOT NULL DEFAULT '[]'::jsonb,
  payment_days int CHECK (payment_days IS NULL OR payment_days >= 0),
  other_terms text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','confirmed')),
  confirmed_at timestamptz,
  confirmed_by text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_project_contracts_project ON public.project_contracts(project_id);
CREATE INDEX IF NOT EXISTS idx_project_contracts_company ON public.project_contracts(company_id);
CREATE INDEX IF NOT EXISTS idx_project_contracts_short_due ON public.project_contracts(retention_short_due_date) WHERE short_reminder_sent_at IS NULL;

CREATE TABLE IF NOT EXISTS public.invoice_deductions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  invoice_id uuid REFERENCES public.sales_invoices(id) ON DELETE CASCADE,
  ksef_invoice_id uuid REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
  contract_id uuid REFERENCES public.project_contracts(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('retention_short','retention_long','cost','other')),
  label text NOT NULL,
  amount numeric(15,2) NOT NULL CHECK (amount > 0),
  due_date date,
  payment_id uuid REFERENCES public.sales_invoice_payments(id) ON DELETE SET NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invoice_deductions_one_invoice CHECK (num_nonnulls(invoice_id, ksef_invoice_id) = 1)
);
CREATE INDEX IF NOT EXISTS idx_invoice_deductions_invoice ON public.invoice_deductions(invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoice_deductions_ksef ON public.invoice_deductions(ksef_invoice_id) WHERE ksef_invoice_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoice_deductions_contract ON public.invoice_deductions(contract_id) WHERE contract_id IS NOT NULL;

-- Dostęp tylko przez API aplikacji (service_role)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['project_contracts','invoice_deductions']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

COMMIT;

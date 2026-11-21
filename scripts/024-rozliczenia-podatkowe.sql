-- ============================================================
-- 024: Rozliczenia podatkowe od księgowej
--   tax_obligations: zatwierdzenie i wysłanie klientowi (approved_*, sent_*), rachunek do wpłaty,
--                    nowy typ PIT4 (zaliczki od wynagrodzeń, PIT-4R)
--   tax_obligation_payments: przelewy z wyciągu do US/ZUS przypisane do zobowiązań
--   client_notifications.type: 'tax_due' (do zapłaty) i 'tax_missing_info' (przelew bez informacji od księgowej)
-- Dotychczasowe zobowiązania (z czasów przed zatwierdzaniem) oznaczamy jako wysłane, żeby klient dalej je widział.
-- Idempotentny. Wycofanie: 024-rozliczenia-podatkowe-ROLLBACK.sql
-- ============================================================
BEGIN;

ALTER TABLE public.tax_obligations ADD COLUMN IF NOT EXISTS approved boolean NOT NULL DEFAULT false;
ALTER TABLE public.tax_obligations ADD COLUMN IF NOT EXISTS approved_by text;
ALTER TABLE public.tax_obligations ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE public.tax_obligations ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE public.tax_obligations ADD COLUMN IF NOT EXISTS sent_by text;
ALTER TABLE public.tax_obligations ADD COLUMN IF NOT EXISTS account_number text;

UPDATE public.tax_obligations
   SET approved = true, approved_at = COALESCE(approved_at, created_at), sent_at = COALESCE(sent_at, created_at)
 WHERE sent_at IS NULL AND created_at < now();

ALTER TABLE public.tax_obligations DROP CONSTRAINT IF EXISTS tax_obligations_tax_type_check;
ALTER TABLE public.tax_obligations ADD CONSTRAINT tax_obligations_tax_type_check
  CHECK (tax_type IN ('VAT', 'PIT', 'PIT4', 'CIT', 'ZUS', 'ZUS_SPOLKA', 'PPK', 'OTHER'));

CREATE INDEX IF NOT EXISTS idx_tax_obligations_company_month ON public.tax_obligations(company_id, month);

CREATE TABLE IF NOT EXISTS public.tax_obligation_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL,
  obligation_id uuid NOT NULL REFERENCES public.tax_obligations(id) ON DELETE CASCADE,
  bank_transaction_id uuid NOT NULL REFERENCES public.bank_transactions(id) ON DELETE CASCADE,
  amount numeric(15,2) NOT NULL CHECK (amount > 0),
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  source text NOT NULL DEFAULT 'auto' CHECK (source IN ('auto', 'manual')),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bank_transaction_id)
);
CREATE INDEX IF NOT EXISTS idx_top_obligation ON public.tax_obligation_payments(obligation_id);
CREATE INDEX IF NOT EXISTS idx_top_company ON public.tax_obligation_payments(company_id);

-- Dostęp tylko przez API aplikacji (service role); API sprawdza firmę i uprawnienie „finance”.
ALTER TABLE public.tax_obligation_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tax_obligation_payments FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on tax_obligation_payments" ON public.tax_obligation_payments;
CREATE POLICY "Service role full access on tax_obligation_payments"
  ON public.tax_obligation_payments FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check
  CHECK (type IN ('missing_documents', 'document_received', 'reminder', 'system', 'retention_reminder', 'bank_uncovered', 'tax_due', 'tax_missing_info'));

COMMIT;

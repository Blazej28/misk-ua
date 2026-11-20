-- ============================================================
-- 019: Dopasowanie wydatków z wyciągu do faktur zakupowych
--   purchase_invoice_payments – zapłaty faktur zakupowych (KSeF, Subject2) powiązane z operacjami z wyciągu
--   client_notifications.type – dopuszcza 'retention_reminder' i 'bank_uncovered'
--     (przypomnienia o kaucji nie zapisywały się, bo typ był odrzucany przez CHECK)
-- Idempotentny. Wycofanie: 019-wyciag-faktury-zakupowe-ROLLBACK.sql
-- ============================================================
BEGIN;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.purchase_invoice_payments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      ksef_invoice_id uuid NOT NULL REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
      bank_transaction_id uuid REFERENCES public.bank_transactions(id) ON DELETE CASCADE,
      amount numeric(15,2) NOT NULL CHECK (amount > 0),
      payment_date date NOT NULL DEFAULT CURRENT_DATE,
      split_payment boolean NOT NULL DEFAULT false,
      vat_amount numeric(15,2),
      source text NOT NULL DEFAULT 'bank_file' CHECK (source IN ('bank_file', 'bank_api', 'manual')),
      note text,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
END $$;

CREATE INDEX IF NOT EXISTS idx_pip_invoice ON public.purchase_invoice_payments(ksef_invoice_id);
CREATE INDEX IF NOT EXISTS idx_pip_bank_tx ON public.purchase_invoice_payments(bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pip_company ON public.purchase_invoice_payments(company_id, payment_date);

-- Dostęp tylko przez API aplikacji (service role); API sprawdza firmę i uprawnienie „finance”.
ALTER TABLE public.purchase_invoice_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role full access on purchase_invoice_payments" ON public.purchase_invoice_payments;
CREATE POLICY "Service role full access on purchase_invoice_payments"
  ON public.purchase_invoice_payments FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Szybkie wyszukiwanie wydatków bez dopasowania
CREATE INDEX IF NOT EXISTS idx_bank_transactions_import ON public.bank_transactions(import_id);

-- Typy powiadomień
ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check
  CHECK (type IN ('missing_documents', 'document_received', 'reminder', 'system', 'retention_reminder', 'bank_uncovered'));

COMMIT;

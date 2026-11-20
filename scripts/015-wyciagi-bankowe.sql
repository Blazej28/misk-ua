-- ============================================================
-- 015: Import wyciągów bankowych i dopasowanie wpłat
--   company_bank_accounts.online_banking_url – link „Pobierz z banku”
--   bank_imports – wgrane pliki wyciągów
--   bank_transactions – operacje z wyciągów (bez duplikatów)
--   sales_invoice_payments.bank_transaction_id → bank_transactions
-- Idempotentny.
-- ============================================================
ALTER TABLE public.company_bank_accounts ADD COLUMN IF NOT EXISTS online_banking_url text;
DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.bank_imports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      bank_account_id uuid REFERENCES public.company_bank_accounts(id) ON DELETE SET NULL,
      file_name text,
      format text NOT NULL,
      date_from date,
      date_to date,
      total_count integer NOT NULL DEFAULT 0,
      new_count integer NOT NULL DEFAULT 0,
      matched_count integer NOT NULL DEFAULT 0,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.bank_transactions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      import_id uuid REFERENCES public.bank_imports(id) ON DELETE SET NULL,
      bank_account_id uuid REFERENCES public.company_bank_accounts(id) ON DELETE SET NULL,
      booking_date date NOT NULL,
      amount numeric(15,2) NOT NULL,
      currency text NOT NULL DEFAULT 'PLN',
      counterparty_name text,
      counterparty_account text,
      title text,
      bank_ref text,
      dedupe_key text NOT NULL,
      status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'matched', 'ignored')),
      matched_amount numeric(15,2) NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_transactions_dedupe ON public.bank_transactions(company_id, dedupe_key);
CREATE INDEX IF NOT EXISTS idx_bank_transactions_company ON public.bank_transactions(company_id, status, booking_date DESC);
CREATE INDEX IF NOT EXISTS idx_sip_bank_tx ON public.sales_invoice_payments(bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_invoice_payments_bank_tx_fk') THEN
    ALTER TABLE public.sales_invoice_payments ADD CONSTRAINT sales_invoice_payments_bank_tx_fk
      FOREIGN KEY (bank_transaction_id) REFERENCES public.bank_transactions(id) ON DELETE SET NULL;
  END IF;
END $$;
ALTER TABLE public.bank_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_transactions ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'bank_imports' AND policyname = 'Service role full access on bank_imports') THEN
    CREATE POLICY "Service role full access on bank_imports" ON public.bank_imports FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'bank_transactions' AND policyname = 'Service role full access on bank_transactions') THEN
    CREATE POLICY "Service role full access on bank_transactions" ON public.bank_transactions FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;

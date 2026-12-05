-- 161 (MiSK Україна): передоплати постачальникам – konta przedpłatowe u dostawców (ОККО, WOG, karty paliwowe, operatorzy, reklamy)
--   supplier_prepaid_accounts           – dostawca, u którego firma trzyma przedpłatę (ЄДРПОУ / РНОКПП / ІПН w kolumnie seller_nip, nazwa, IBAN, słowa z tytułu)
--   bank_transactions.prepaid_account_id – wydatek z wyciągu to zasilenie tego konta przedpłatowego
--   purchase_invoice_payments.source     – dopuszcza 'prepaid' (faktura rozliczona z salda przedpłaty)
-- Rozliczenie faktury z przedpłaty to zwykłe powiązanie w purchase_invoice_payments z operacją zasilenia
-- (bank_transaction_id), więc saldo = suma zasileń − suma rozliczonych faktur.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 161-konta-przedplatowe-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.supplier_prepaid_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  seller_nip text,
  seller_name text NOT NULL,
  counterparty_account text,
  title_hint text,
  auto_settle boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_supplier_prepaid_nip ON public.supplier_prepaid_accounts(company_id, seller_nip) WHERE seller_nip IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_supplier_prepaid_company ON public.supplier_prepaid_accounts(company_id);

ALTER TABLE public.bank_transactions ADD COLUMN IF NOT EXISTS prepaid_account_id uuid REFERENCES public.supplier_prepaid_accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_bank_transactions_prepaid ON public.bank_transactions(prepaid_account_id) WHERE prepaid_account_id IS NOT NULL;

ALTER TABLE public.purchase_invoice_payments DROP CONSTRAINT IF EXISTS purchase_invoice_payments_source_check;
ALTER TABLE public.purchase_invoice_payments ADD CONSTRAINT purchase_invoice_payments_source_check
  CHECK (source IN ('bank_file', 'bank_api', 'manual', 'prepaid'));

-- Dostęp tylko przez API aplikacji (service role); API sprawdza firmę i uprawnienie „bank”.
ALTER TABLE public.supplier_prepaid_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role full access on supplier_prepaid_accounts" ON public.supplier_prepaid_accounts;
CREATE POLICY "Service role full access on supplier_prepaid_accounts" ON public.supplier_prepaid_accounts
  FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;

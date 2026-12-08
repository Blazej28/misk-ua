-- 204: Faktury dla nierezydentów, wielojęzyczne i walutowe (port PL 218).
--   * sales_invoices.exchange_rate_source – skąd kurs: 'nbu' (pobrany z НБУ), 'manual' (wpisany), 'original' (korekta = kurs faktury pierwotnej)
--   * sales_invoices.transaction_type – rodzaj transakcji: domestic, export (ст. 195 ПКУ), services_non_eu (п. 186.3 ПКУ);
--     wdt / services_eu / domestic_rc dopuszczone w CHECK tylko dla zgodności z kodem wspólnym (w UA aplikacja ich nie wystawi)
--   * sales_invoices.vies_* – sprawdzenie numeru VAT UE nabywcy z UE w VIES
--   * sales_invoices.classification_* – potwierdzenie rodzaju operacji przez księgową / osobę z uprawnieniem „finance”
--   * sales_invoice_payments.exchange_rate* – kurs НБУ z dnia zapłaty (курсові різниці)
--   * doc_language bez zmian w bazie (tekst): nowe wartości 'en' i 'de'
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 204-faktury-nierezydenci-waluty-ROLLBACK.sql
ALTER TABLE public.sales_invoices
  ADD COLUMN IF NOT EXISTS exchange_rate_source text,
  ADD COLUMN IF NOT EXISTS transaction_type text,
  ADD COLUMN IF NOT EXISTS vies_status text,
  ADD COLUMN IF NOT EXISTS vies_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS vies_request_id text,
  ADD COLUMN IF NOT EXISTS vies_name text,
  ADD COLUMN IF NOT EXISTS vies_address text,
  ADD COLUMN IF NOT EXISTS classification_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS classification_confirmed_by text,
  ADD COLUMN IF NOT EXISTS classification_fingerprint text,
  ADD COLUMN IF NOT EXISTS classification_requested_at timestamptz;

ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_transaction_type_check;
ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_transaction_type_check
  CHECK (transaction_type IS NULL OR transaction_type IN ('domestic', 'wdt', 'export', 'services_eu', 'services_non_eu', 'domestic_rc'));
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_vies_status_check;
ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_vies_status_check
  CHECK (vies_status IS NULL OR vies_status IN ('valid', 'invalid', 'unavailable'));

-- Dotychczasowe faktury walutowe: kurs ze źródłem = pobrany z НБУ, bez = wpisany ręcznie
UPDATE public.sales_invoices
   SET exchange_rate_source = CASE WHEN exchange_rate_table IS NOT NULL AND exchange_rate_table <> '' THEN 'nbu' ELSE 'manual' END
 WHERE exchange_rate IS NOT NULL AND exchange_rate_source IS NULL;

ALTER TABLE public.sales_invoice_payments
  ADD COLUMN IF NOT EXISTS exchange_rate numeric(12,6),
  ADD COLUMN IF NOT EXISTS exchange_rate_date date,
  ADD COLUMN IF NOT EXISTS exchange_rate_table text;

CREATE INDEX IF NOT EXISTS sales_invoices_classification_pending_idx
  ON public.sales_invoices (company_id) WHERE status = 'draft' AND classification_requested_at IS NOT NULL;

NOTIFY pgrst, 'reload schema';

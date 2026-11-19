-- ============================================================
-- 008: Etap 2 – wystawianie faktur w SuperKsięgowej i wysyłka do KSeF
--
-- Tworzy:
--   invoice_settings        – ustawienia fakturowania firmy (numeracja, domyślne wartości)
--   invoice_counters        – liczniki numeracji (atomowe, funkcja next_invoice_number)
--   company_bank_accounts   – konta bankowe firmy do faktur
--   invoice_products        – katalog produktów i usług
--   sales_invoices          – faktury wystawione w aplikacji (+ pola wysyłki do KSeF)
--   sales_invoice_items     – pozycje faktur (także stan „przed korektą”)
--
-- Idempotentny: można uruchomić drugi raz. Całość w jednej transakcji.
-- Typ company_id jest brany z companies.id (w produkcji: text).
-- RLS włączony bez polityk dla anon/authenticated: dostęp wyłącznie przez
-- API aplikacji (klucz service_role), które samo sprawdza uprawnienia.
-- ============================================================

BEGIN;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a
  WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';

  -- 1. Ustawienia fakturowania (jeden wiersz na firmę)
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.invoice_settings (
      company_id %s PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
      number_pattern text NOT NULL DEFAULT '{NR}/{MM}/{RRRR}',
      number_reset text NOT NULL DEFAULT 'monthly' CHECK (number_reset IN ('monthly', 'yearly', 'never')),
      correction_pattern text NOT NULL DEFAULT 'KOR/{NR}/{MM}/{RRRR}',
      default_payment_days integer NOT NULL DEFAULT 14 CHECK (default_payment_days BETWEEN 0 AND 365),
      default_payment_method text NOT NULL DEFAULT 'transfer',
      default_place_of_issue text,
      default_calc_from text NOT NULL DEFAULT 'net' CHECK (default_calc_from IN ('net', 'gross')),
      default_notes text,
      seller_email text,
      seller_phone text,
      seller_country text NOT NULL DEFAULT 'PL',
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);

  -- 2. Liczniki numeracji
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.invoice_counters (
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      series text NOT NULL,
      period text NOT NULL,
      last_number integer NOT NULL DEFAULT 0,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (company_id, series, period)
    )$f$, id_type);

  -- 3. Konta bankowe
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.company_bank_accounts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      name text,
      account_number text NOT NULL,
      bank_name text,
      swift text,
      currency text NOT NULL DEFAULT 'PLN',
      is_default boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);

  -- 4. Katalog produktów i usług
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.invoice_products (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      name text NOT NULL,
      kind text NOT NULL DEFAULT 'service' CHECK (kind IN ('product', 'service')),
      unit text NOT NULL DEFAULT 'szt.',
      net_price numeric(18,4) NOT NULL DEFAULT 0,
      vat_rate text NOT NULL DEFAULT '23',
      currency text NOT NULL DEFAULT 'PLN',
      pkwiu text,
      gtu text,
      active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);

  -- 5. Faktury wystawione
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.sales_invoices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      kind text NOT NULL DEFAULT 'VAT',
      status text NOT NULL DEFAULT 'draft',
      number text,
      number_seq integer,
      number_period text,
      issue_date date NOT NULL DEFAULT CURRENT_DATE,
      sale_date date,
      place_of_issue text,
      due_date date,
      payment_method text NOT NULL DEFAULT 'transfer',
      payment_status text NOT NULL DEFAULT 'unpaid',
      paid_amount numeric(15,2) NOT NULL DEFAULT 0,
      bank_account_id uuid,
      bank_account text,
      currency text NOT NULL DEFAULT 'PLN',
      exchange_rate numeric(12,6),
      exchange_rate_date date,
      exchange_rate_table text,
      calc_from text NOT NULL DEFAULT 'net',
      seller jsonb NOT NULL DEFAULT '{}'::jsonb,
      buyer_id_type text NOT NULL DEFAULT 'NIP',
      buyer_nip text,
      buyer_eu_code text,
      buyer_tax_id text,
      buyer_name text,
      buyer_address text,
      buyer_postal_code text,
      buyer_city text,
      buyer_country text NOT NULL DEFAULT 'PL',
      buyer_email text,
      net_total numeric(15,2) NOT NULL DEFAULT 0,
      vat_total numeric(15,2) NOT NULL DEFAULT 0,
      gross_total numeric(15,2) NOT NULL DEFAULT 0,
      vat_total_pln numeric(15,2),
      vat_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
      exemption_type text,
      exemption_basis text,
      split_payment boolean NOT NULL DEFAULT false,
      reverse_charge boolean NOT NULL DEFAULT false,
      cash_method boolean NOT NULL DEFAULT false,
      notes text,
      corrected_invoice_id uuid,
      corrected_number text,
      corrected_issue_date date,
      corrected_ksef_number text,
      correction_type text,
      correction_reason text,
      ksef_status text NOT NULL DEFAULT 'not_sent',
      ksef_number text,
      ksef_session_ref text,
      ksef_invoice_ref text,
      ksef_sent_at timestamptz,
      ksef_accepted_at timestamptz,
      ksef_error text,
      ksef_upo text,
      xml_content text,
      xml_hash text,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
END $$;

-- 5a. CHECK-i (odtwarzane, żeby drugi przebieg miał aktualne wartości)
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_kind_check;
ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_kind_check
  CHECK (kind IN ('VAT', 'KOR', 'ZAL', 'ROZ', 'UPR', 'KOR_ZAL', 'KOR_ROZ'));
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_status_check;
ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_status_check
  CHECK (status IN ('draft', 'issued', 'cancelled'));
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_ksef_status_check;
ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_ksef_status_check
  CHECK (ksef_status IN ('not_sent', 'queued', 'sending', 'processing', 'accepted', 'rejected', 'error'));
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_calc_from_check;
ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_calc_from_check
  CHECK (calc_from IN ('net', 'gross'));
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_buyer_id_type_check;
ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_buyer_id_type_check
  CHECK (buyer_id_type IN ('NIP', 'UE', 'OTHER', 'NONE'));
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_payment_status_check;
ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_payment_status_check
  CHECK (payment_status IN ('unpaid', 'partial', 'paid'));
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_correction_type_check;
ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_correction_type_check
  CHECK (correction_type IS NULL OR correction_type IN ('amount', 'non_amount'));

-- 5b. Powiązania (dodawane tylko raz)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_invoices_corrected_fk') THEN
    ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_corrected_fk
      FOREIGN KEY (corrected_invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_invoices_bank_account_fk') THEN
    ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_bank_account_fk
      FOREIGN KEY (bank_account_id) REFERENCES public.company_bank_accounts(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 6. Pozycje faktur
CREATE TABLE IF NOT EXISTS public.sales_invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.sales_invoices(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 1,
  is_before boolean NOT NULL DEFAULT false,
  product_id uuid REFERENCES public.invoice_products(id) ON DELETE SET NULL,
  name text NOT NULL,
  pkwiu text,
  gtu text,
  unit text NOT NULL DEFAULT 'szt.',
  quantity numeric(18,6) NOT NULL DEFAULT 1,
  unit_price numeric(18,4) NOT NULL DEFAULT 0,
  discount_pct numeric(7,4) NOT NULL DEFAULT 0,
  vat_rate text NOT NULL DEFAULT '23',
  net numeric(15,2) NOT NULL DEFAULT 0,
  vat numeric(15,2) NOT NULL DEFAULT 0,
  gross numeric(15,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Indeksy
CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_invoices_number
  ON public.sales_invoices(company_id, number) WHERE number IS NOT NULL AND status <> 'cancelled';
CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_invoices_ksef_number
  ON public.sales_invoices(ksef_number) WHERE ksef_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sales_invoices_company_date ON public.sales_invoices(company_id, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_invoices_ksef_status ON public.sales_invoices(company_id, ksef_status);
CREATE INDEX IF NOT EXISTS idx_sales_invoice_items_invoice ON public.sales_invoice_items(invoice_id, position);
CREATE INDEX IF NOT EXISTS idx_company_bank_accounts_company ON public.company_bank_accounts(company_id);
CREATE INDEX IF NOT EXISTS idx_invoice_products_company ON public.invoice_products(company_id, active);

-- 8. Atomowe nadawanie kolejnego numeru (zwraca numer porządkowy w okresie)
CREATE OR REPLACE FUNCTION public.next_invoice_number(p_company_id text, p_series text, p_period text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE n integer;
BEGIN
  INSERT INTO public.invoice_counters AS c (company_id, series, period, last_number, updated_at)
  VALUES (p_company_id, p_series, p_period, 1, now())
  ON CONFLICT (company_id, series, period)
  DO UPDATE SET last_number = c.last_number + 1, updated_at = now()
  RETURNING last_number INTO n;
  RETURN n;
END
$fn$;
REVOKE ALL ON FUNCTION public.next_invoice_number(text, text, text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.next_invoice_number(text, text, text) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.next_invoice_number(text, text, text) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.next_invoice_number(text, text, text) TO service_role';
  END IF;
END $$;

-- 9. RLS: włączony, dostęp tylko dla service_role (API aplikacji)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['invoice_settings', 'invoice_counters', 'company_bank_accounts',
                           'invoice_products', 'sales_invoices', 'sales_invoice_items']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      EXECUTE format('DROP POLICY IF EXISTS "Service role full access on %s" ON public.%I', t, t);
      EXECUTE format('CREATE POLICY "Service role full access on %s" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
    END IF;
  END LOOP;
END $$;

COMMIT;

-- Kontrola: każda tabela powinna mieć „jest”
SELECT t AS tabela,
       CASE WHEN to_regclass('public.' || t) IS NOT NULL THEN 'jest' ELSE 'BRAK' END AS stan
FROM unnest(ARRAY['invoice_settings', 'invoice_counters', 'company_bank_accounts',
                  'invoice_products', 'sales_invoices', 'sales_invoice_items']) AS t;

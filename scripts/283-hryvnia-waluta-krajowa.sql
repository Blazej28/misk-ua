-- 283: Гривня як національна валюта в сумах рахунків (MISK-FUNC-109).
-- Kolumny net_pln/vat_pln/gross_pln (nazwa z wersji PL) = kwoty w walucie krajowej. Dotąd walutą krajową
-- był tu złoty: 1000 PLN liczyło się jak 1000 UAH. Teraz krajowa jest hrywna, a PLN przelicza się po kursie НБУ.
-- Kolumny wyliczane nie mają indeksów, widoków ani zależności (sprawdzone 23.12.2026), więc tworzymy je od nowa;
-- wartości istniejących faktur baza przelicza sama. Skrypt można uruchomić wiele razy.

ALTER TABLE public.sales_invoices
  DROP COLUMN IF EXISTS net_pln,
  DROP COLUMN IF EXISTS vat_pln,
  DROP COLUMN IF EXISTS gross_pln;

ALTER TABLE public.sales_invoices
  ADD COLUMN net_pln numeric GENERATED ALWAYS AS (
    CASE WHEN COALESCE(currency, 'UAH') = 'UAH' THEN net_total
      ELSE round(COALESCE(net_total, 0) * COALESCE(exchange_rate, 1), 2)
    END) STORED,
  ADD COLUMN vat_pln numeric GENERATED ALWAYS AS (
    CASE WHEN COALESCE(currency, 'UAH') = 'UAH' THEN vat_total
      ELSE COALESCE(vat_total_pln, round(COALESCE(vat_total, 0) * COALESCE(exchange_rate, 1), 2))
    END) STORED,
  ADD COLUMN gross_pln numeric GENERATED ALWAYS AS (
    CASE WHEN COALESCE(currency, 'UAH') = 'UAH' THEN gross_total
      ELSE round(COALESCE(net_total, 0) * COALESCE(exchange_rate, 1), 2) + COALESCE(vat_total_pln, round(COALESCE(vat_total, 0) * COALESCE(exchange_rate, 1), 2))
    END) STORED;

ALTER TABLE public.ksef_imported_invoices
  DROP COLUMN IF EXISTS net_pln,
  DROP COLUMN IF EXISTS vat_pln,
  DROP COLUMN IF EXISTS gross_pln;

ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN net_pln numeric GENERATED ALWAYS AS (
    CASE WHEN COALESCE(currency, 'UAH') = 'UAH' THEN net_amount
      ELSE round(COALESCE(net_amount, 0) * COALESCE(exchange_rate, 1), 2)
    END) STORED,
  ADD COLUMN vat_pln numeric GENERATED ALWAYS AS (
    CASE WHEN COALESCE(currency, 'UAH') = 'UAH' OR vat_in_pln THEN vat_amount
      ELSE round(COALESCE(vat_amount, 0) * COALESCE(exchange_rate, 1), 2)
    END) STORED,
  ADD COLUMN gross_pln numeric GENERATED ALWAYS AS (
    CASE WHEN COALESCE(currency, 'UAH') = 'UAH' THEN gross_amount
      WHEN vat_in_pln THEN round(COALESCE(net_amount, 0) * COALESCE(exchange_rate, 1), 2) + COALESCE(vat_amount, 0)
      ELSE round(COALESCE(gross_amount, 0) * COALESCE(exchange_rate, 1), 2)
    END) STORED;

COMMENT ON COLUMN public.sales_invoices.net_pln IS 'Netto w walucie krajowej (UAH)';
COMMENT ON COLUMN public.sales_invoices.vat_pln IS 'ПДВ w walucie krajowej (UAH)';
COMMENT ON COLUMN public.sales_invoices.gross_pln IS 'Brutto w walucie krajowej (UAH)';
COMMENT ON COLUMN public.ksef_imported_invoices.net_pln IS 'Netto w walucie krajowej (UAH)';
COMMENT ON COLUMN public.ksef_imported_invoices.vat_pln IS 'ПДВ w walucie krajowej (UAH)';
COMMENT ON COLUMN public.ksef_imported_invoices.gross_pln IS 'Brutto w walucie krajowej (UAH)';

-- Domyślna waluta
ALTER TABLE public.office_commissions ALTER COLUMN currency SET DEFAULT 'UAH';
ALTER TABLE public.shop_orders ALTER COLUMN currency SET DEFAULT 'UAH';
ALTER TABLE public.shop_settlement_ops ALTER COLUMN currency SET DEFAULT 'UAH';

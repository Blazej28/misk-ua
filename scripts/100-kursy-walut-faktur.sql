-- 100: faktury w walutach obcych przeliczane na PLN (kurs średni NBP z ostatniego dnia
-- roboczego przed datą wystawienia; art. 31a ustawy o VAT, art. 11a ustawy o PIT).
-- Kolumny *_pln liczy baza; aplikacja uzupełnia tylko kurs (exchange_rate).

-- Faktury pobrane z KSeF
alter table public.ksef_imported_invoices
  add column if not exists exchange_rate numeric(12,6),
  add column if not exists exchange_rate_date date,
  add column if not exists exchange_rate_table text,
  add column if not exists exchange_rate_source text,
  -- KSeF podaje VAT faktury walutowej już w PLN (P_14_xW); wtedy true
  add column if not exists vat_in_pln boolean not null default false;

alter table public.ksef_imported_invoices
  add column if not exists net_pln numeric generated always as (
    case when coalesce(currency, 'PLN') = 'PLN' then net_amount
         else round(coalesce(net_amount, 0) * coalesce(exchange_rate, 1), 2) end) stored,
  add column if not exists vat_pln numeric generated always as (
    case when coalesce(currency, 'PLN') = 'PLN' or vat_in_pln then vat_amount
         else round(coalesce(vat_amount, 0) * coalesce(exchange_rate, 1), 2) end) stored,
  add column if not exists gross_pln numeric generated always as (
    case when coalesce(currency, 'PLN') = 'PLN' then gross_amount
         when vat_in_pln then round(coalesce(net_amount, 0) * coalesce(exchange_rate, 1), 2) + coalesce(vat_amount, 0)
         else round(coalesce(gross_amount, 0) * coalesce(exchange_rate, 1), 2) end) stored;

-- Faktury wystawione w aplikacji (kurs i VAT w PLN już są w exchange_rate / vat_total_pln)
alter table public.sales_invoices
  add column if not exists net_pln numeric generated always as (
    case when coalesce(currency, 'PLN') = 'PLN' then net_total
         else round(coalesce(net_total, 0) * coalesce(exchange_rate, 1), 2) end) stored,
  add column if not exists vat_pln numeric generated always as (
    case when coalesce(currency, 'PLN') = 'PLN' then vat_total
         else coalesce(vat_total_pln, round(coalesce(vat_total, 0) * coalesce(exchange_rate, 1), 2)) end) stored,
  add column if not exists gross_pln numeric generated always as (
    case when coalesce(currency, 'PLN') = 'PLN' then gross_total
         else round(coalesce(net_total, 0) * coalesce(exchange_rate, 1), 2)
              + coalesce(vat_total_pln, round(coalesce(vat_total, 0) * coalesce(exchange_rate, 1), 2)) end) stored;

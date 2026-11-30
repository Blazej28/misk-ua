-- Cofnięcie 100: usuwa kolumny kursów i kwot w PLN
alter table public.sales_invoices drop column if exists gross_pln, drop column if exists vat_pln, drop column if exists net_pln;
alter table public.ksef_imported_invoices
  drop column if exists gross_pln, drop column if exists vat_pln, drop column if exists net_pln,
  drop column if exists vat_in_pln, drop column if exists exchange_rate_source,
  drop column if exists exchange_rate_table, drop column if exists exchange_rate_date, drop column if exists exchange_rate;

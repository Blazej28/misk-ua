-- UA 219: faktura rozliczona kompensatą / potrąceniem (sprzedaż i zakupy).
-- Sprzedaż: wpłata method 'compensation' w sales_invoice_payments + dokument przeciwstawny (offset_doc);
--   offset_amount na fakturze = suma takich wpłat (bez wpłat z korekt in minus „Коригування …”).
-- Zakupy (ksef_imported_invoices): offset_amount wliczone w paid_amount, data i dokument kompensaty.
alter table public.sales_invoice_payments add column if not exists offset_doc text;
alter table public.sales_invoices add column if not exists offset_amount numeric(15,2) not null default 0;
alter table public.archived_invoices add column if not exists offset_amount numeric(15,2) not null default 0;
alter table public.ksef_imported_invoices
  add column if not exists offset_amount numeric(15,2) not null default 0,
  add column if not exists offset_date date,
  add column if not exists offset_doc text;

-- Istniejące kompensaty (np. potrącenia z umowy) od razu widoczne na listach
update public.sales_invoices i set offset_amount = s.total
from (select invoice_id, sum(amount) total from public.sales_invoice_payments
      where invoice_id is not null and method = 'compensation' and coalesce(note, '') not like 'Коригування %'
      group by invoice_id) s
where s.invoice_id = i.id;
update public.ksef_imported_invoices i set offset_amount = s.total
from (select ksef_invoice_id, sum(amount) total from public.sales_invoice_payments
      where ksef_invoice_id is not null and method = 'compensation' and coalesce(note, '') not like 'Коригування %'
      group by ksef_invoice_id) s
where s.ksef_invoice_id = i.id;
update public.archived_invoices i set offset_amount = s.total
from (select archived_invoice_id, sum(amount) total from public.sales_invoice_payments
      where archived_invoice_id is not null and method = 'compensation' and coalesce(note, '') not like 'Коригування %'
      group by archived_invoice_id) s
where s.archived_invoice_id = i.id;

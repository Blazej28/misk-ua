-- ROLLBACK UA 219: usuwa kolumny kompensaty (wpłaty-kompensaty w sales_invoice_payments zostają jako zwykłe wpłaty)
alter table public.ksef_imported_invoices drop column if exists offset_amount, drop column if exists offset_date, drop column if exists offset_doc;
alter table public.archived_invoices drop column if exists offset_amount;
alter table public.sales_invoices drop column if exists offset_amount;
alter table public.sales_invoice_payments drop column if exists offset_doc;

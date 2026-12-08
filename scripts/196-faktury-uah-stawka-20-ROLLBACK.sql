-- ROLLBACK 196: przywraca domyślne '23'.
alter table public.sales_invoice_items alter column vat_rate set default '23';
alter table public.invoice_products alter column vat_rate set default '23';

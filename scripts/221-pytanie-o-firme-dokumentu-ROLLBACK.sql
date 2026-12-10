-- ROLLBACK 221: przywraca klucz obcy invoice_id → sales_invoices (pytania 'company_move' o dokumenty zostają usunięte,
-- bo nie wskazują faktury sprzedaży).
begin;
drop trigger if exists whatsapp_pending_cleanup on public.sales_invoices;
drop trigger if exists whatsapp_pending_cleanup on public.documents;
drop function if exists public.whatsapp_pending_cleanup_sales_invoice();
drop function if exists public.whatsapp_pending_cleanup_document();
delete from public.whatsapp_pending_invoices w where not exists (select 1 from public.sales_invoices s where s.id = w.invoice_id);
alter table public.whatsapp_pending_invoices drop constraint if exists whatsapp_pending_invoices_invoice_id_fkey;
alter table public.whatsapp_pending_invoices
  add constraint whatsapp_pending_invoices_invoice_id_fkey foreign key (invoice_id) references public.sales_invoices(id) on delete cascade;
commit;

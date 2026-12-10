-- 221: pytanie MiSKI „Ten dokument jest dla firmy X – zapisać tam?” (whatsapp_pending_invoices.kind = 'company_move')
-- trzyma w invoice_id id DOKUMENTU (tabela documents), a klucz obcy pozwalał tylko na id faktury sprzedaży –
-- zapis pytania kończył się błędem i MiSKA zamiast zapytać zapisywała dokument w aktywnej firmie.
-- Klucz obcy zastępują dwa wyzwalacze, które jak dotąd sprzątają oczekujące pytania po usunięciu faktury / dokumentu.
begin;

alter table public.whatsapp_pending_invoices drop constraint if exists whatsapp_pending_invoices_invoice_id_fkey;

create or replace function public.whatsapp_pending_cleanup_sales_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.whatsapp_pending_invoices where invoice_id = old.id and kind <> 'company_move';
  return old;
end $$;

create or replace function public.whatsapp_pending_cleanup_document() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.whatsapp_pending_invoices where invoice_id = old.id and kind = 'company_move';
  return old;
end $$;

revoke all on function public.whatsapp_pending_cleanup_sales_invoice() from public, anon, authenticated;
revoke all on function public.whatsapp_pending_cleanup_document() from public, anon, authenticated;

drop trigger if exists whatsapp_pending_cleanup on public.sales_invoices;
create trigger whatsapp_pending_cleanup after delete on public.sales_invoices
  for each row execute function public.whatsapp_pending_cleanup_sales_invoice();

drop trigger if exists whatsapp_pending_cleanup on public.documents;
create trigger whatsapp_pending_cleanup after delete on public.documents
  for each row execute function public.whatsapp_pending_cleanup_document();

commit;

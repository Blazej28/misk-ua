-- 091 (2026-11-27): docelowy cennik aplikacji (netto) i nowe pozycje zużycia.
-- 1) Nowe ceny w usage_pricing: pobranie faktury z KSeF, WhatsApp powiadomienie i marketing,
--    1 GB przechowywania / miesiąc, abonament za firmę / miesiąc.
--    (cost_invoice_price = faktura kosztowa z OCR, whatsapp_out_price = wysłana w ramach rozmowy)
-- 2) Funkcja company_storage_bytes: ile miejsca zajmują dokumenty firmy (XML z KSeF, pliki w
--    „Moje dokumenty”, załączniki w Storage) dodane przed podaną datą. Tylko dla service_role.
-- 3) Cennik wystawcy (V TASK) ustawiony na nowe ceny; poprzedni wiersz w kopii _kopia_091_usage_pricing.
-- Faktury już wystawione się nie zmieniają (ceny trafiają tylko na nowe faktury).
-- Cofnięcie: 091-cennik-aplikacji-ROLLBACK.sql
alter table public.usage_pricing
  add column if not exists ksef_invoice_price numeric(12,4) not null default 0,
  add column if not exists whatsapp_notification_price numeric(12,4) not null default 0,
  add column if not exists whatsapp_marketing_price numeric(12,4) not null default 0,
  add column if not exists storage_gb_price numeric(12,4) not null default 0,
  add column if not exists subscription_price numeric(12,4) not null default 0;

create index if not exists documents_company_created_idx on public.documents (company_id, created_at);

create or replace function public.company_storage_bytes(p_company text, p_until timestamptz)
returns bigint
language sql
stable
security definer
set search_path = public, storage
as $$
  select
    coalesce((select sum(octet_length(k.xml_content)) from public.ksef_imported_invoices k
              where k.company_id = p_company and k.xml_content is not null
                and coalesce(k.xml_downloaded_at, k.created_at) < p_until), 0)
  + coalesce((select sum(d.file_size) from public.documents d
              where d.company_id = p_company and d.created_at < p_until), 0)
  + coalesce((select sum((o.metadata->>'size')::bigint) from storage.objects o
              where left(o.name, length(p_company) + 1) = p_company || '/' and o.created_at < p_until), 0)
$$;
revoke all on function public.company_storage_bytes(text, timestamptz) from public, anon, authenticated;
grant execute on function public.company_storage_bytes(text, timestamptz) to service_role;

create table if not exists public._kopia_091_usage_pricing as select * from public.usage_pricing;
alter table public._kopia_091_usage_pricing enable row level security;

insert into public.usage_pricing (company_id, sales_invoice_price, ksef_invoice_price, cost_invoice_price,
  whatsapp_in_price, whatsapp_out_price, whatsapp_notification_price, whatsapp_marketing_price,
  ai_1k_tokens_price, storage_gb_price, subscription_price, updated_at)
select c.id, 0.50, 0.20, 0.80, 0.05, 0.05, 0.15, 0.30, 0.03, 2.00, 49.00, now()
from public.companies c
where c.id = coalesce(
  (select s.value from public.system_settings s where s.key = 'billing_company_id' and s.value <> ''),
  (select c2.id from public.companies c2 where c2.nip = '9542901862' and c2.deleted_at is null limit 1))
on conflict (company_id) do update set
  sales_invoice_price = excluded.sales_invoice_price,
  ksef_invoice_price = excluded.ksef_invoice_price,
  cost_invoice_price = excluded.cost_invoice_price,
  whatsapp_in_price = excluded.whatsapp_in_price,
  whatsapp_out_price = excluded.whatsapp_out_price,
  whatsapp_notification_price = excluded.whatsapp_notification_price,
  whatsapp_marketing_price = excluded.whatsapp_marketing_price,
  ai_1k_tokens_price = excluded.ai_1k_tokens_price,
  storage_gb_price = excluded.storage_gb_price,
  subscription_price = excluded.subscription_price,
  updated_at = now();

-- Cofnięcie 091: przywraca poprzedni cennik i usuwa nowe kolumny oraz funkcję.
delete from public.usage_pricing;
insert into public.usage_pricing (company_id, sales_invoice_price, cost_invoice_price, whatsapp_in_price,
  whatsapp_out_price, ai_1k_tokens_price, updated_by, updated_at)
select company_id, sales_invoice_price, cost_invoice_price, whatsapp_in_price,
  whatsapp_out_price, ai_1k_tokens_price, updated_by, updated_at
from public._kopia_091_usage_pricing;
alter table public.usage_pricing
  drop column if exists ksef_invoice_price,
  drop column if exists whatsapp_notification_price,
  drop column if exists whatsapp_marketing_price,
  drop column if exists storage_gb_price,
  drop column if exists subscription_price;
drop function if exists public.company_storage_bytes(text, timestamptz);
drop index if exists public.documents_company_created_idx;
drop table if exists public._kopia_091_usage_pricing;

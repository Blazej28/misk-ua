-- Cofnięcie 071. UWAGA: najpierw usuwa firmy demo (z ich danymi, kaskadowo), potem kolumny i tabele.
delete from public.companies where is_demo;
delete from public.users where is_demo and not exists (select 1 from public.company_users cu where cu.user_id = users.id);
drop table if exists public.work_protocols;
alter table public.sales_offers drop column if exists vehicle;
drop table if exists public.demo_leads;
drop index if exists public.companies_demo_idx;
alter table public.companies drop column if exists demo_last_used_at;
alter table public.companies drop column if exists demo_kind;
alter table public.companies drop column if exists is_demo;
alter table public.users drop column if exists is_demo;

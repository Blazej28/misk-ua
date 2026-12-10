-- ROLLBACK UA 218: demo z konta
drop index if exists public.demo_leads_source_user_idx;
alter table public.demo_leads drop column if exists views;
alter table public.demo_leads drop column if exists source_role;
alter table public.demo_leads drop column if exists source_user_id;

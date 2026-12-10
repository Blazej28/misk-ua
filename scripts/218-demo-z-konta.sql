-- UA 218: demo dla osoby już zalogowanej (protokolant, księgowa, właściciel) – bez ponownej rejestracji.
-- demo_leads: z którego prawdziwego konta weszła osoba, jej rola i historia oglądanych dem (data + branża).
alter table public.demo_leads add column if not exists source_user_id text references public.users(id) on delete set null;
alter table public.demo_leads add column if not exists source_role text;
alter table public.demo_leads add column if not exists views jsonb not null default '[]'::jsonb;
create index if not exists demo_leads_source_user_idx on public.demo_leads (source_user_id) where source_user_id is not null;

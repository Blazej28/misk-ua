-- Cofnięcie 082: usuwa przypisania projektów do protokolantów, prośby o dostęp i kolumnę project_id w protokołach.
drop table if exists public.protocol_project_requests;
drop table if exists public.protocol_writer_projects;
drop index if exists public.site_protocols_project_idx;
alter table public.site_protocols drop column if exists project_id;

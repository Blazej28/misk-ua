-- Wycofanie 070
drop index if exists public.company_invitations_pending_request_email;
alter table public.company_invitations drop column if exists requester_phone;
alter table public.company_invitations drop column if exists requester_name;

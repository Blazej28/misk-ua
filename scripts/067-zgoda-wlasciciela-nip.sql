-- 067: Zgoda właściciela na dołączenie do firmy (ten sam NIP)
-- 1) Jeden aktywny NIP = jedna firma. Zabezpiecza przed wyścigiem dwóch rejestracji z tym samym NIP
--    (druga osoba nie może założyć „drugiej” firmy i stać się jej właścicielem).
create unique index if not exists companies_nip_active_unique
  on public.companies (nip)
  where deleted_at is null and nip is not null;

-- 2) Akceptując prośbę, właściciel może nadać też rolę „Właściciel” (API to dopuszcza,
--    a ograniczenie w bazie blokowało zapis decyzji i prośba wisiała jako „czeka”).
alter table public.company_invitations drop constraint if exists company_invitations_role_check;
alter table public.company_invitations add constraint company_invitations_role_check
  check (role = any (array['company_owner','company_admin','accountant','hr','invoicer','viewer']));

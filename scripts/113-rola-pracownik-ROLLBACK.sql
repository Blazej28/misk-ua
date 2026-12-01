-- Cofnięcie 113: przywraca listę ról bez „Pracownika”.
-- Nie zmienia ról ludzi: jeśli ktoś ma już rolę „Pracownik”, skrypt przerwie się z błędem.
-- Wtedy najpierw zmień tym osobom rolę w Ustawienia → Dostępy firmy (albo usuń zaproszenia).
do $$
begin
  if exists (select 1 from public.company_users where role = 'employee')
     or exists (select 1 from public.company_invitations where role = 'employee') then
    raise exception 'Są osoby lub zaproszenia z rolą Pracownik – najpierw zmień im rolę';
  end if;
end $$;

alter table public.company_users drop constraint if exists company_users_role_check;
alter table public.company_users add constraint company_users_role_check
  check (role = any (array['company_owner','company_admin','accountant','hr','invoicer','viewer']));

alter table public.company_invitations drop constraint if exists company_invitations_role_check;
alter table public.company_invitations add constraint company_invitations_role_check
  check (role = any (array['company_owner','company_admin','accountant','hr','invoicer','viewer']));

drop index if exists public.documents_file_path_idx;

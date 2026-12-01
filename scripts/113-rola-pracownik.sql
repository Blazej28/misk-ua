-- 113: Rola „Pracownik” (employee) w zespole firmy.
-- Pracownik dodaje dokumenty i faktury kosztowe i widzi tylko to, co sam dodał
-- (documents.uploaded_by, ksef_imported_invoices.submitted_by). Ograniczenie robi aplikacja (API),
-- tu tylko dopuszczamy nową wartość roli w członkostwach i zaproszeniach.
alter table public.company_users drop constraint if exists company_users_role_check;
alter table public.company_users add constraint company_users_role_check
  check (role = any (array['company_owner','company_admin','accountant','hr','invoicer','viewer','employee']));

alter table public.company_invitations drop constraint if exists company_invitations_role_check;
alter table public.company_invitations add constraint company_invitations_role_check
  check (role = any (array['company_owner','company_admin','accountant','hr','invoicer','viewer','employee']));

-- Plik → dokument (sprawdzanie dostępu do plików w /api/files)
create index if not exists documents_file_path_idx on public.documents (file_path);

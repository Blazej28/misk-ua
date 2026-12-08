-- ROLLBACK: 197-pozyczki-i-uzyczenia.sql
-- Usuwa rejestr pożyczek i użyczeń (operacje z wyciągu zostają, tracą tylko przypięcie).
begin;
drop index if exists public.bank_transactions_financing_idx;
alter table public.bank_transactions drop column if exists financing_id;
drop table if exists public.company_financing_files;
drop table if exists public.company_financing;
commit;

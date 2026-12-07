-- UA · baza misk-ua · ROLLBACK migracji 171 · BUG-003
-- Przywraca domyślne prawa Supabase dla ról anon i authenticated w schemacie public.
-- RLS zostaje włączone (było włączone na wszystkich tabelach aplikacji już przed zmianą).
begin;
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
commit;

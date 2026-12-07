-- UA · baza misk-ua · migracja 171 · BUG-003 ролі та доступи
-- Cel: baza jako druga linia obrony. Aplikacja czyta i zapisuje dane wyłącznie przez serwer
-- (klucz service_role, sprawdzanie firmy i roli w lib/auth/company-access.ts). Przeglądarka używa
-- klucza anon tylko do wysyłki plików przez podpisane linki Storage (schemat storage, nie public).
-- Dlatego role anon i authenticated nie potrzebują żadnych praw do tabel w schemacie public.
-- Skrypt jest idempotentny (można uruchomić kilka razy).

begin;

-- 1. RLS włączone na KAŻDEJ tabeli w public (także nowych / tymczasowych). Bez polityk dla anon/authenticated
--    = brak dostępu z kluczem anon; service_role omija RLS jak dotąd.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and not rowsecurity loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- 2. Odebranie praw do tabel i sekwencji kluczom publicznym (anon) i zalogowanym przez Supabase Auth
--    (aplikacja nie używa Supabase Auth). Nawet przypadkowa polityka „using (true)” nie otworzy danych firm.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- 3. To samo dla tabel tworzonych w przyszłości (migracje uruchamiane jako postgres).
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

commit;

-- Sprawdzenie (powinno zwrócić 0 i 0):
-- select (select count(*) from pg_tables where schemaname='public' and not rowsecurity) as tabele_bez_rls,
--        (select count(distinct table_name) from information_schema.role_table_grants
--          where table_schema='public' and grantee in ('anon','authenticated')) as tabele_z_prawami_anon;

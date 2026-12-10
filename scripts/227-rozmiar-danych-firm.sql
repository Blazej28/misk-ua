-- 227 (2026-12-10): rozmiar danych firm w bazie – do panelu superadmina „Zużycie firm” (/nimda/zuzycie-firm).
-- company_data_footprint(): dla każdej tabeli public z kolumną company_id liczba wierszy i bajtów (pg_column_size) na firmę.
-- company_data_size(): suma na firmę + 5 największych tabel (jeden wiersz na firmę).
-- Tabele kopii zapasowych (nazwa od „_”) są pomijane. Tylko service_role. Bez zmian w danych.
-- Cofnięcie: 227-rozmiar-danych-firm-ROLLBACK.sql
create or replace function public.company_data_footprint()
returns table(company_id text, table_name text, row_count bigint, row_bytes bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  r record;
begin
  for r in
    select c.relname
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and a.attname = 'company_id'
      and not a.attisdropped
      and left(c.relname, 1) <> '_'
  loop
    return query execute format(
      'select t.company_id::text, %L::text, count(*)::bigint, coalesce(sum(pg_column_size(t.*)), 0)::bigint
         from public.%I t where t.company_id is not null group by 1',
      r.relname, r.relname);
  end loop;
end
$$;

-- Suma na firmę (jeden wiersz na firmę, żeby nie trafić w limit 1000 wierszy API) + 5 największych tabel.
create or replace function public.company_data_size()
returns table(company_id text, row_count bigint, row_bytes bigint, top_tables jsonb)
language sql
stable
security definer
set search_path = public
as $$
  with f as (select * from public.company_data_footprint()),
  ranked as (
    select f.*, row_number() over (partition by f.company_id order by f.row_bytes desc) rn from f
  )
  select r.company_id,
         sum(r.row_count)::bigint,
         sum(r.row_bytes)::bigint,
         coalesce(jsonb_agg(jsonb_build_object('table', r.table_name, 'rows', r.row_count, 'bytes', r.row_bytes)
                   order by r.row_bytes desc) filter (where r.rn <= 5), '[]'::jsonb)
  from ranked r
  group by r.company_id
$$;

revoke all on function public.company_data_footprint() from public, anon, authenticated;
revoke all on function public.company_data_size() from public, anon, authenticated;
grant execute on function public.company_data_footprint() to service_role;
grant execute on function public.company_data_size() to service_role;

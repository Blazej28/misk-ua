-- Cofnięcie 000-schemat-calosc.sql (MiSK Україна): usuwa WSZYSTKIE tabele, widoki, funkcje i sekwencje ze schematu public.
-- UWAGA: kasuje też dane. Używaj tylko na świeżej bazie misk-ua, gdy import struktury trzeba powtórzyć.
-- Pliki w Storage (invoice-attachments, upload-staging, voice-messages, tire-photos) zostają.
set client_min_messages = warning;
begin;
do $$
declare r record;
begin
  for r in select viewname from pg_views where schemaname = 'public' loop
    execute format('drop view if exists public.%I cascade', r.viewname);
  end loop;
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('drop table if exists public.%I cascade', r.tablename);
  end loop;
  for r in select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute 'drop function if exists ' || r.sig || ' cascade';
  end loop;
  for r in select sequencename from pg_sequences where schemaname = 'public' loop
    execute format('drop sequence if exists public.%I cascade', r.sequencename);
  end loop;
end $$;
commit;

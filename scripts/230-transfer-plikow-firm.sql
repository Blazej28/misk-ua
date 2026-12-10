-- 230 (2026-12-10): licznik transferu plików per firma i miesiąc – do panelu superadmina „Zużycie firm”.
-- Każde otwarcie pliku przez /api/files (prywatny Vercel Blob) kosztuje transfer, więc liczymy osobno:
--   original_* – pełne pliki (PDF, oryginały zdjęć, „Pobierz oryginał”), preview_* – lekkie podglądy dużych zdjęć.
-- Zapis tylko przez RPC record_file_transfer (service_role). Cofnięcie: 230-transfer-plikow-firm-ROLLBACK.sql
create table if not exists public.company_file_transfer (
  company_id text not null,
  month date not null,
  original_bytes bigint not null default 0,
  original_count integer not null default 0,
  preview_bytes bigint not null default 0,
  preview_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (company_id, month)
);

alter table public.company_file_transfer enable row level security;
revoke all on table public.company_file_transfer from anon, authenticated;

create or replace function public.record_file_transfer(p_company text, p_kind text, p_bytes bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m date := date_trunc('month', now() at time zone 'Europe/Kyiv')::date;
  is_orig boolean := p_kind = 'original';
begin
  if p_company is null or coalesce(p_bytes, 0) <= 0 or p_kind not in ('original', 'preview') then
    return;
  end if;
  insert into public.company_file_transfer as t (company_id, month, original_bytes, original_count, preview_bytes, preview_count)
  values (
    p_company, m,
    case when is_orig then p_bytes else 0 end, case when is_orig then 1 else 0 end,
    case when is_orig then 0 else p_bytes end, case when is_orig then 0 else 1 end
  )
  on conflict (company_id, month) do update set
    original_bytes = t.original_bytes + excluded.original_bytes,
    original_count = t.original_count + excluded.original_count,
    preview_bytes = t.preview_bytes + excluded.preview_bytes,
    preview_count = t.preview_count + excluded.preview_count,
    updated_at = now();
end;
$$;

revoke all on function public.record_file_transfer(text, text, bigint) from public, anon, authenticated;
grant execute on function public.record_file_transfer(text, text, bigint) to service_role;

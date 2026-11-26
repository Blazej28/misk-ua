-- 070: Osoba, która przy rejestracji podała NIP firmy z systemu, od razu trafia na listę
-- „Osoby z dostępem” jako oczekująca. Właściciel zaznacza uprawnienia i zatwierdza.
-- Zmiany wyłącznie addytywne.

-- Dane z formularza rejestracji (osoba nie ma jeszcze konta, więc user_id jest pusty)
alter table public.company_invitations add column if not exists requester_name text;
alter table public.company_invitations add column if not exists requester_phone text;

-- Szybkie wyszukanie oczekującej prośby po adresie (jedna prośba na adres i firmę)
create index if not exists company_invitations_pending_request_email
  on public.company_invitations (company_id, lower(email))
  where kind = 'request' and status = 'pending';

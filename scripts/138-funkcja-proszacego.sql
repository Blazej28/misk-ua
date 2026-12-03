-- 138: Prośba o dostęp do firmy – funkcja w firmie podana przez proszącego (np. „Członek zarządu”).
-- Zmiana wyłącznie addytywna (nowa, pusta kolumna).
alter table public.company_invitations add column if not exists requester_position text;

-- ROLLBACK 199: usuwa historię dostępów (tabela company_access_events). Aplikacja działa dalej bez niej
-- (karta „Historia dostępów” pokaże pustą listę, zapis wpisów tylko loguje błąd, zespół działa normalnie).
BEGIN;
DROP TABLE IF EXISTS public.company_access_events;
COMMIT;

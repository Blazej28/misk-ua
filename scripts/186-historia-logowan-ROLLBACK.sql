-- ROLLBACK 186: usuwa historię logowań (tabela user_login_events). Aplikacja działa dalej bez niej
-- (karta „Історія входів” pokaże pustą listę, logowanie nie zależy od tej tabeli).
BEGIN;
DROP TABLE IF EXISTS public.user_login_events;
COMMIT;

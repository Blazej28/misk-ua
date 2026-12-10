-- ROLLBACK 245 (UA, baza misk-ua): usuwa licznik nieudanych logowań (logowanie wraca do limitu w pamięci serwera).
drop table if exists public.auth_login_failures;

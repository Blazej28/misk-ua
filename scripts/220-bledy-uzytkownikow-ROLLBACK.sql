-- ROLLBACK UA 220: usuwa dziennik błędów widzianych przez użytkowników.
drop table if exists public.user_error_events;

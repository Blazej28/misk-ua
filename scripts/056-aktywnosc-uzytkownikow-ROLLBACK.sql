-- Wycofanie 056: usuwa statystyki aktywności użytkowników (program działa dalej, zapis jest po prostu pomijany).
DROP FUNCTION IF EXISTS public.user_activity_add(date, text, text, text, text, integer, integer);
DROP TABLE IF EXISTS public.user_activity_daily;

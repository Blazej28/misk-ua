-- Wycofanie 059: usuwa katalog zakładek i liczniki kliknięć (statystyki wejść i czasu z 056 zostają).
DROP FUNCTION IF EXISTS public.user_action_add(date, text, text, text, text, integer);
DROP TABLE IF EXISTS public.user_action_daily;
DROP TABLE IF EXISTS public.activity_tab_catalog;

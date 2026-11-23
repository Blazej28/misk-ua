-- Wycofanie 041: usuwa tabele ksiąg JDG (ustawienia PIT, zapisy ręczne, korekty, spisy z natury).
-- UWAGA: kasuje zapisy ręczne i ustawienia wpisane w ekranie Księgi. Dokumenty i faktury zostają.
BEGIN;
DROP TABLE IF EXISTS public.kpir_inventories;
DROP TABLE IF EXISTS public.kpir_overrides;
DROP TABLE IF EXISTS public.kpir_entries;
DROP TABLE IF EXISTS public.pit_settings;
COMMIT;

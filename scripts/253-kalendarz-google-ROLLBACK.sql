-- Wycofanie 253: odłącza wszystkie Kalendarze Google (tokeny) i usuwa listę wizyt wpisanych z maili rezerwacji.
-- Wydarzenia już dodane w Kalendarzach Google zostają u ludzi w Google.
DROP TABLE IF EXISTS public.calendar_imported_events;
DROP TABLE IF EXISTS public.calendar_connections;

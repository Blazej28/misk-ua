-- ROLLBACK UA 211: usuwa moduł „Wizyty i rezerwacje”
-- UWAGA: kasuje wizyty, propozycje terminów, listę oczekujących, usługi, zasoby i dziennik wiadomości modułu.
-- Rozszerzenie btree_gist zostaje (nie szkodzi, mogą go używać inne tabele).
BEGIN;

DROP TABLE IF EXISTS public.booking_messages;
DROP TABLE IF EXISTS public.booking_waitlist;
DROP TABLE IF EXISTS public.booking_offers;
DROP TABLE IF EXISTS public.booking_appointments;
DROP TABLE IF EXISTS public.booking_services;
DROP TABLE IF EXISTS public.booking_resources;
DROP TABLE IF EXISTS public.booking_settings;

UPDATE public.companies SET disabled_modules = array_remove(disabled_modules, 'bookings')
 WHERE 'bookings' = ANY (disabled_modules);

DO $$
DECLARE d text;
BEGIN
  SELECT column_default INTO d FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'disabled_modules';
  IF d IS NOT NULL AND position('bookings' in d) > 0 THEN
    EXECUTE format('ALTER TABLE public.companies ALTER COLUMN disabled_modules SET DEFAULT array_remove(%s, %L)', d, 'bookings');
  END IF;
END $$;

COMMIT;

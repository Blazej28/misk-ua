-- ROLLBACK 177: usuwa moduł „Przechowalnia opon”
-- UWAGA: kasuje klientów przechowalni, komplety, historię, opłaty i kalendarz wymian.
-- Zdjęcia w magazynie „tire-photos” zostają (usuń bucket ręcznie w Supabase → Storage, jeśli trzeba).
-- Faktury sprzedaży wystawione z rozliczeń przechowalni zostają bez zmian.
BEGIN;

DROP TABLE IF EXISTS public.tire_messages;
DROP TABLE IF EXISTS public.tire_appointments;
DROP TABLE IF EXISTS public.tire_charges;
DROP TABLE IF EXISTS public.tire_events;
DROP TABLE IF EXISTS public.tire_set_photos;
DROP TABLE IF EXISTS public.tire_stays;
DROP TABLE IF EXISTS public.tire_sets;
DROP TABLE IF EXISTS public.tire_locations;
DROP TABLE IF EXISTS public.tire_vehicles;
DROP TABLE IF EXISTS public.tire_customers;
DROP TABLE IF EXISTS public.tire_settings;

UPDATE public.companies SET disabled_modules = array_remove(disabled_modules, 'tire_storage')
 WHERE 'tire_storage' = ANY (disabled_modules);

DO $$
DECLARE d text;
BEGIN
  SELECT column_default INTO d FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'disabled_modules';
  IF d IS NOT NULL AND position('tire_storage' in d) > 0 THEN
    EXECUTE format('ALTER TABLE public.companies ALTER COLUMN disabled_modules SET DEFAULT array_remove(%s, %L)', d, 'tire_storage');
  END IF;
END $$;

COMMIT;

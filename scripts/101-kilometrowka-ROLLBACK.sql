-- Cofnięcie 101: usuwa kilometrówkę (przejazdy, liczniki miesięcy, stałe trasy) i ustawienia stawek aut
DROP TABLE IF EXISTS public.vehicle_routes;
DROP TABLE IF EXISTS public.vehicle_mileage_months;
DROP TABLE IF EXISTS public.vehicle_trips;
ALTER TABLE public.vehicles DROP COLUMN IF EXISTS rate_per_km, DROP COLUMN IF EXISTS rate_class, DROP COLUMN IF EXISTS usage_kind, DROP COLUMN IF EXISTS vat26_date;

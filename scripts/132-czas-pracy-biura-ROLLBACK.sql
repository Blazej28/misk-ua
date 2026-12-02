-- Wycofanie 132: ewidencja czasu pracy biura i rentowność klientów (usuwa wpisy czasu, stawki pracowników i opłaty klientów)
DROP TABLE IF EXISTS public.office_time_settings;
DROP TABLE IF EXISTS public.office_staff_rates;
ALTER TABLE public.office_client_settings DROP COLUMN IF EXISTS monthly_fee;
DROP TABLE IF EXISTS public.office_time_entries;

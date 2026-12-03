-- Cofnięcie 143
DROP TABLE IF EXISTS public.zus_registrations;
ALTER TABLE public.zus_client_settings DROP COLUMN IF EXISTS nfz_code;

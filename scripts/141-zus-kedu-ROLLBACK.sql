-- Cofnięcie 141: usuwa PESEL właściciela, kod tytułu i datę pobrania pliku KEDU.
-- Wiersze miesięcy bez oznaczenia „DRA wysłana” (powstałe tylko przy pobraniu pliku) zostaną usunięte.
DELETE FROM public.zus_months WHERE declared_at IS NULL;
ALTER TABLE public.zus_months ALTER COLUMN declared_at SET DEFAULT now();
ALTER TABLE public.zus_months ALTER COLUMN declared_at SET NOT NULL;
ALTER TABLE public.zus_months DROP COLUMN IF EXISTS kedu_generated_at;
ALTER TABLE public.zus_client_settings DROP COLUMN IF EXISTS title_code;
ALTER TABLE public.zus_client_settings DROP COLUMN IF EXISTS owner_pesel;

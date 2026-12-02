-- Wycofanie 127: usuwa propozycje odrzucone, wpisy wyposażenia i rodzaj 'wyp'.
-- UWAGA: kasuje wpisy z ewidencji wyposażenia (kind = 'wyp').
BEGIN;
DROP TABLE IF EXISTS public.fixed_asset_skips;
DELETE FROM public.fixed_assets WHERE kind = 'wyp';
ALTER TABLE public.fixed_assets DROP COLUMN IF EXISTS ksef_line_no;
ALTER TABLE public.fixed_assets DROP CONSTRAINT IF EXISTS fixed_assets_kind_check;
ALTER TABLE public.fixed_assets ADD CONSTRAINT fixed_assets_kind_check CHECK (kind IN ('st', 'wnip'));
COMMIT;

-- Wycofanie 042: usuwa ewidencję środków trwałych i WNiP.
-- UWAGA: kasuje wpisane środki trwałe i ulepszenia. Faktury z KSeF zostają.
BEGIN;
DROP TABLE IF EXISTS public.fixed_asset_changes;
DROP TABLE IF EXISTS public.fixed_assets;
COMMIT;

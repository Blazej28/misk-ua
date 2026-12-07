-- ROLLBACK 195: usuwa szkice przyjęcia ze zdjęć (tire_intake_drafts).
-- Zdjęcia szkiców w magazynie „tire-photos/…/drafts” zostają; komplety i ich zdjęcia bez zmian.
BEGIN;
DROP TABLE IF EXISTS public.tire_intake_drafts;
COMMIT;

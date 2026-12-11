-- Wycofanie 239: usuwa licznik dymka MiSKI (dymek pokaże się znowu jak przy pierwszych logowaniach).
BEGIN;
DROP TABLE IF EXISTS public.miska_help_bubble;
COMMIT;

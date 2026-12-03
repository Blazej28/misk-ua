-- Wycofanie 154: usuwa historię wysyłek do MF (numery referencyjne i UPO). Same pliki JPK zostają.
BEGIN;
DROP TABLE IF EXISTS public.mf_submissions;
COMMIT;

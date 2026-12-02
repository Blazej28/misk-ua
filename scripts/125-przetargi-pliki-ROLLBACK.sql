-- Cofnięcie 125: usuwa listę plików przetargów (same pliki zostają w magazynie)
ALTER TABLE public.public_tender_marks DROP COLUMN IF EXISTS files;

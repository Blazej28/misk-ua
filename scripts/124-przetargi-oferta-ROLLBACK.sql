-- Cofnięcie 124: odpina oferty od przetargów (oferty i oznaczenia zostają)
ALTER TABLE public.public_tender_marks DROP COLUMN IF EXISTS offer_id;

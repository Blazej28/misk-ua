-- Wycofanie 078: usuwa zapamiętane sformułowania (oferty zachowują swoje pozycje i dopasowania).
BEGIN;
DROP TABLE IF EXISTS public.offer_item_synonyms;
COMMIT;

-- Wycofanie 097: dokumenty zostają w „Moje dokumenty”, tracą tylko przypięcie do umowy leasingu.
ALTER TABLE public.documents DROP COLUMN IF EXISTS lease_doc_type;
ALTER TABLE public.documents DROP COLUMN IF EXISTS lease_id;

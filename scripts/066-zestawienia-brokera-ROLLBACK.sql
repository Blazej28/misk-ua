-- Wycofanie 066: zestawienia wracają do rodzaju „INNE”, przywraca poprzednią listę rodzajów
BEGIN;
UPDATE public.personal_tax_documents SET kind = 'INNE' WHERE kind = 'ZESTAWIENIE';
ALTER TABLE public.personal_tax_documents DROP CONSTRAINT IF EXISTS personal_tax_documents_kind_check;
ALTER TABLE public.personal_tax_documents ADD CONSTRAINT personal_tax_documents_kind_check
  CHECK (kind IN ('PIT-11', 'PIT-11A', 'PIT-8C', 'PIT-40A', 'IFT-1', 'UPO', 'ZEZNANIE', 'INNE'));
COMMIT;

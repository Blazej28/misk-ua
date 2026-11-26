-- 066: nowy rodzaj dokumentu w koncie prywatnym: ZESTAWIENIE (roczny raport od brokera / banku / giełdy krypto)
-- Bez tej migracji aplikacja zapisuje takie pliki jako „INNE” (kwoty i tak są odczytane).
-- Wycofanie: 066-zestawienia-brokera-ROLLBACK.sql
BEGIN;
ALTER TABLE public.personal_tax_documents DROP CONSTRAINT IF EXISTS personal_tax_documents_kind_check;
ALTER TABLE public.personal_tax_documents ADD CONSTRAINT personal_tax_documents_kind_check
  CHECK (kind IN ('PIT-11', 'PIT-11A', 'PIT-8C', 'PIT-40A', 'IFT-1', 'ZESTAWIENIE', 'UPO', 'ZEZNANIE', 'INNE'));
COMMIT;

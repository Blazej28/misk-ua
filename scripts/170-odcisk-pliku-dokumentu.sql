-- UA 170: Odcisk pliku dokumentu (SHA-256 zawartości) – BUG-005 (baza misk-ua)
--   Ten sam plik wysłany drugi raz (WhatsApp, e-mail na adres firmy, „Dodaj dokument”) nie tworzy drugiego
--   dokumentu w firmie: aplikacja liczy odcisk przy zapisie i szuka go w documents.file_sha256.
--   Bez tej kolumny aplikacja działa jak dotąd (sprawdza tylko nazwę i rozmiar przy „Dodaj dokument”).
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 170-odcisk-pliku-dokumentu-ROLLBACK.sql
BEGIN;

ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS file_sha256 text;
COMMENT ON COLUMN public.documents.file_sha256 IS 'SHA-256 zawartości pliku (hex) – wykrywanie dubli przy WhatsApp / e-mail / Dodaj dokument';
CREATE INDEX IF NOT EXISTS documents_company_file_sha256_idx
  ON public.documents (company_id, file_sha256)
  WHERE file_sha256 IS NOT NULL;

COMMIT;

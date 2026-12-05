-- Wycofanie 162 (UA): usuwa WZ od dostawców i ich pozycje oraz kolumny numerów WZ na fakturach zakupowych.
-- Przed wycofaniem bazy wycofaj kod (poprzednie wdrożenie w Vercel).
-- Projekty już przeniesione z WZ na faktury (project_id faktury, invoice_line_allocations) ZOSTAJĄ –
-- to zwykły opis faktury, który użytkownik mógł potem poprawić.
BEGIN;

DROP INDEX IF EXISTS public.idx_kii_wz_numbers;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS wz_applied_at;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS wz_scanned_at;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS wz_numbers;
DROP TABLE IF EXISTS public.received_delivery_note_lines;
DROP TABLE IF EXISTS public.received_delivery_notes;

COMMIT;

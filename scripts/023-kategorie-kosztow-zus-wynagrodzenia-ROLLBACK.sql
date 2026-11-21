-- Wycofanie 023: usuwa kategorie dodane przez 023, tylko te jeszcze nieużyte na żadnej fakturze
-- i założone nie wcześniej niż podany czas uruchomienia 023 (podmień znacznik czasu).
DELETE FROM public.invoice_categories ic
WHERE ic.name IN ('Użyczenia / pożyczki', 'Opłaty bankowe', 'ZUS', 'PIT-4', 'Wynagrodzenia')
  AND ic.created_at >= TIMESTAMPTZ '2026-11-21 07:08:00+00'
  AND NOT EXISTS (SELECT 1 FROM public.ksef_imported_invoices k WHERE k.category_id = ic.id);

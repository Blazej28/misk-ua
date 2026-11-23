-- Wycofanie 032. Usuwa tylko kategorie FACHOWCY dodane przez 032, które nie są użyte na żadnej fakturze ani pozycji.
-- Kolumnę archived_at usuwa na końcu: zarchiwizowane kategorie wrócą na listy wyboru (dane faktur się nie zmieniają).
DELETE FROM public.invoice_categories ic
WHERE ic.company_id = 'company-1780865862829-lmpe3yveb'
  AND ic.name IN ('BHP', 'Usługi prawne', 'Balkony/tarasy', 'Poprawki', 'Wykończenie mieszkań', 'Wykończenie przemysłowe', 'Płytki', 'RBH', 'Ścianki/GK', 'Serwis aut', 'Sprzątanie', 'Szpachlowanie', 'Woda', 'Firmowe', 'Hydroizolacja balkony', 'Naprawa narzędzi', 'Orth', 'Malowanie', 'Sufity modułowe', 'Badania medyczne', 'Auta', 'Przetargi', 'Wszystkie zakresy', 'Obsługa budowy', 'Termoizolacja - wełny', 'Demontaż')
  AND ic.created_at >= TIMESTAMPTZ '2026-11-23 00:00:00+00'
  AND NOT EXISTS (SELECT 1 FROM public.ksef_imported_invoices k WHERE k.category_id = ic.id)
  AND NOT EXISTS (SELECT 1 FROM public.invoice_line_allocations l WHERE l.category_id = ic.id);

ALTER TABLE public.invoice_categories DROP COLUMN IF EXISTS archived_at;

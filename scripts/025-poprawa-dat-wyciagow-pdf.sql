-- 025: poprawa dat operacji źle odczytanych z wyciągów PDF (firma FACHOWCY, rachunek …872199).
-- Najpierw kopia zapasowa (tabele backup_025_*), potem:
--  1) usunięcie 2 duplikatów z ponownego wgrania tych samych PDF (zły rok / zamieniony dzień z miesiącem),
--     razem z ich importami (po 1 operacji każdy),
--  2) poprawa dat 3 operacji, które w oryginalnym imporcie miały zamieniony dzień z miesiącem,
--  3) przeliczenie okresów importów.
-- Wycofanie: scripts/025-poprawa-dat-wyciagow-pdf-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.backup_025_bank_transactions AS
  SELECT * FROM public.bank_transactions WHERE id IN (
    '589ab6ef-de0b-46d4-8b27-258dc4b298d7', -- 2027-01-27 FILTRUS -56,05: duplikat operacji z 2026-01-27 (ponowne wgranie Wyciag_1)
    '6d3dd30a-4c09-4684-a0ed-2fa7ff934c54', -- 2026-08-07 allegro -937,60: duplikat (ponowne wgranie Wyciag_8)
    '4cd6bf6b-5c47-4a3c-9745-395cac303fc3', -- 2026-07-08 → 2026-08-07 allegro -937,60 (Wyciag_8 = sierpień)
    'd52175ba-feff-47bd-a434-cb06c101c198', -- 2026-07-06 → 2026-06-07 zwrot -360 (Wyciag_6 = czerwiec)
    '3cc54f5e-6a90-4f26-bbeb-6ff6888aaba2'  -- 2026-07-06 → 2026-06-07 zasilenie -1300 (Wyciag_6 = czerwiec)
  );
CREATE TABLE IF NOT EXISTS public.backup_025_bank_imports AS
  SELECT * FROM public.bank_imports WHERE id IN (
    '5ecec12a-9f87-4c4f-9c13-e8ec1102e9f3', 'dfc8cfcc-c460-4712-8940-552b3f52be07',
    '8aef4e35-f5c1-4dc4-a3cb-1480b59a00d2', '72aa48a0-af1d-4966-acc7-4ed0a334ceea'
  );
-- Kopie bez dostępu z API (RLS bez polityk = tylko service_role)
ALTER TABLE public.backup_025_bank_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_025_bank_imports ENABLE ROW LEVEL SECURITY;

-- 1) duplikaty (bez płatności i dokumentów — sprawdzone)
DELETE FROM public.bank_transactions WHERE id IN ('589ab6ef-de0b-46d4-8b27-258dc4b298d7', '6d3dd30a-4c09-4684-a0ed-2fa7ff934c54');
DELETE FROM public.bank_imports WHERE id IN ('5ecec12a-9f87-4c4f-9c13-e8ec1102e9f3', 'dfc8cfcc-c460-4712-8940-552b3f52be07')
  AND NOT EXISTS (SELECT 1 FROM public.bank_transactions t WHERE t.import_id = bank_imports.id);

-- 2) daty i klucze duplikatów
UPDATE public.bank_transactions SET booking_date = '2026-08-07',
  dedupe_key = 'v2|85102018110000090203872199|2026-08-07|-937.60|PLN#1' WHERE id = '4cd6bf6b-5c47-4a3c-9745-395cac303fc3';
UPDATE public.bank_transactions SET booking_date = '2026-06-07',
  dedupe_key = 'v2|85102018110000090203872199|2026-06-07|-360.00|PLN#1' WHERE id = 'd52175ba-feff-47bd-a434-cb06c101c198';
UPDATE public.bank_transactions SET booking_date = '2026-06-07',
  dedupe_key = 'v2|85102018110000090203872199|2026-06-07|-1300.00|PLN#1' WHERE id = '3cc54f5e-6a90-4f26-bbeb-6ff6888aaba2';

-- 3) okresy importów
UPDATE public.bank_imports i SET
  date_from = (SELECT min(booking_date) FROM public.bank_transactions t WHERE t.import_id = i.id),
  date_to   = (SELECT max(booking_date) FROM public.bank_transactions t WHERE t.import_id = i.id)
WHERE i.id IN ('8aef4e35-f5c1-4dc4-a3cb-1480b59a00d2', '72aa48a0-af1d-4966-acc7-4ed0a334ceea');

COMMIT;

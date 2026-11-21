-- Wycofanie 025: przywraca operacje i importy z kopii backup_025_*.
BEGIN;
INSERT INTO public.bank_imports SELECT * FROM public.backup_025_bank_imports b
  WHERE NOT EXISTS (SELECT 1 FROM public.bank_imports i WHERE i.id = b.id);
UPDATE public.bank_imports i SET date_from = b.date_from, date_to = b.date_to
  FROM public.backup_025_bank_imports b WHERE i.id = b.id;
UPDATE public.bank_transactions t SET booking_date = b.booking_date, dedupe_key = b.dedupe_key
  FROM public.backup_025_bank_transactions b WHERE t.id = b.id;
INSERT INTO public.bank_transactions SELECT * FROM public.backup_025_bank_transactions b
  WHERE NOT EXISTS (SELECT 1 FROM public.bank_transactions t WHERE t.id = b.id);
COMMIT;
-- Po sprawdzeniu można usunąć kopie: DROP TABLE public.backup_025_bank_transactions, public.backup_025_bank_imports;

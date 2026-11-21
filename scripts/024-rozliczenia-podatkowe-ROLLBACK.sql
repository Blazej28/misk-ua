-- Wycofanie 024: usuwa powiązania przelewów z zobowiązaniami i kolumny zatwierdzania.
-- Przed wycofaniem bazy wycofaj kod (poprzednie wdrożenie w Vercel).
-- Operacje z wyciągu przypisane do zobowiązań wracają do stanu „nowe”.
-- Kwoty zapłacone (tax_obligations.paid_amount) i statusy zostają. Zobowiązania typu PIT4 zamieniamy na PIT.

BEGIN;

UPDATE public.bank_transactions bt
   SET matched_amount = 0, status = 'new'
 WHERE EXISTS (SELECT 1 FROM public.tax_obligation_payments p WHERE p.bank_transaction_id = bt.id);

DROP TABLE IF EXISTS public.tax_obligation_payments;
DROP INDEX IF EXISTS public.idx_tax_obligations_company_month;

-- PIT4 → PIT; gdy dla miesiąca jest już PIT, sumujemy kwoty do istniejącego wiersza
UPDATE public.tax_obligations p
   SET amount = p.amount + q.amount, paid_amount = COALESCE(p.paid_amount, 0) + COALESCE(q.paid_amount, 0)
  FROM public.tax_obligations q
 WHERE q.tax_type = 'PIT4' AND p.tax_type = 'PIT' AND p.company_id = q.company_id AND p.month = q.month;
DELETE FROM public.tax_obligations q
 WHERE q.tax_type = 'PIT4'
   AND EXISTS (SELECT 1 FROM public.tax_obligations p WHERE p.tax_type = 'PIT' AND p.company_id = q.company_id AND p.month = q.month);
UPDATE public.tax_obligations SET tax_type = 'PIT' WHERE tax_type = 'PIT4';
ALTER TABLE public.tax_obligations DROP CONSTRAINT IF EXISTS tax_obligations_tax_type_check;
ALTER TABLE public.tax_obligations ADD CONSTRAINT tax_obligations_tax_type_check
  CHECK (tax_type IN ('VAT', 'PIT', 'CIT', 'ZUS', 'ZUS_SPOLKA', 'PPK', 'OTHER'));

ALTER TABLE public.tax_obligations DROP COLUMN IF EXISTS approved;
ALTER TABLE public.tax_obligations DROP COLUMN IF EXISTS approved_by;
ALTER TABLE public.tax_obligations DROP COLUMN IF EXISTS approved_at;
ALTER TABLE public.tax_obligations DROP COLUMN IF EXISTS sent_at;
ALTER TABLE public.tax_obligations DROP COLUMN IF EXISTS sent_by;
ALTER TABLE public.tax_obligations DROP COLUMN IF EXISTS account_number;

UPDATE public.client_notifications SET type = 'system' WHERE type IN ('tax_due', 'tax_missing_info');
ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check
  CHECK (type IN ('missing_documents', 'document_received', 'reminder', 'system', 'retention_reminder', 'bank_uncovered'));

COMMIT;

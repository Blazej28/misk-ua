-- Wycofanie 161: usuwa konta przedpłatowe dostawców.
-- Przed wycofaniem bazy wycofaj kod (poprzednie wdrożenie w Vercel).
-- Faktury rozliczone z przedpłaty wracają do „nieopłacona / częściowo”: usuwamy ich powiązania (source 'prepaid')
-- i odejmujemy te kwoty z paid_amount. Zasilenia wracają do „Do rozliczenia” na wyciągu.
BEGIN;

UPDATE public.ksef_imported_invoices i
   SET paid_amount = NULLIF(GREATEST(0, COALESCE(i.paid_amount, 0) - p.total), 0),
       payment_status = CASE
         WHEN COALESCE(i.paid_amount, 0) - p.total <= 0.005 THEN 'unpaid'
         WHEN COALESCE(i.paid_amount, 0) - p.total >= COALESCE(i.gross_amount, 0) - 0.005 THEN 'paid'
         ELSE 'partial' END,
       paid_at = CASE WHEN COALESCE(i.paid_amount, 0) - p.total >= COALESCE(i.gross_amount, 0) - 0.005 THEN i.paid_at ELSE NULL END,
       payment_method = CASE WHEN i.payment_method = 'prepaid' THEN NULL ELSE i.payment_method END,
       updated_at = now()
  FROM (SELECT ksef_invoice_id, SUM(amount) AS total FROM public.purchase_invoice_payments WHERE source = 'prepaid' GROUP BY ksef_invoice_id) p
 WHERE p.ksef_invoice_id = i.id;

DELETE FROM public.purchase_invoice_payments WHERE source = 'prepaid';

UPDATE public.bank_transactions SET status = 'new', matched_amount = 0 WHERE prepaid_account_id IS NOT NULL;

ALTER TABLE public.purchase_invoice_payments DROP CONSTRAINT IF EXISTS purchase_invoice_payments_source_check;
ALTER TABLE public.purchase_invoice_payments ADD CONSTRAINT purchase_invoice_payments_source_check
  CHECK (source IN ('bank_file', 'bank_api', 'manual'));

DROP INDEX IF EXISTS public.idx_bank_transactions_prepaid;
ALTER TABLE public.bank_transactions DROP COLUMN IF EXISTS prepaid_account_id;
DROP TABLE IF EXISTS public.supplier_prepaid_accounts;

COMMIT;

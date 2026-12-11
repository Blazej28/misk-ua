-- ROLLBACK: wraca do kluczy u:/e:. Wybory w:/p: są czyszczone (dokument wraca do „osoba, która przesłała”),
-- osoby dodane tylko do zwrotów (p:) są usuwane. Pracownicy dodani do Kadr zostają w kartotece.
UPDATE public.ksef_imported_invoices SET refund_to = NULL WHERE refund_to ~ '^[wp]:';
DELETE FROM public.expense_refund_payees WHERE person_key ~ '^[wp]:';
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_refund_to_check;
ALTER TABLE public.ksef_imported_invoices
  ADD CONSTRAINT ksef_imported_invoices_refund_to_check
  CHECK (refund_to IS NULL OR refund_to ~ '^[ue]:[A-Za-z0-9_-]{1,64}$');
ALTER TABLE public.expense_refund_payees DROP CONSTRAINT IF EXISTS expense_refund_payees_person_key_check;
ALTER TABLE public.expense_refund_payees
  ADD CONSTRAINT expense_refund_payees_person_key_check
  CHECK (person_key ~ '^[ue]:[A-Za-z0-9_-]{1,64}$');

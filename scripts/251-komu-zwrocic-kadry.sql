-- Faktury → Zakupy → lista „Komu zwrócić?”: oprócz zespołu (u:) i pracowników z employees (e:)
-- można wybrać osobę z kartoteki Kadr (w: = attendance_workers) albo osobę dodaną tylko do zwrotów
-- przez „+ Dodaj pracownika” (p: = expense_refund_payees). Poszerzamy dozwolone klucze.
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_refund_to_check;
ALTER TABLE public.ksef_imported_invoices
  ADD CONSTRAINT ksef_imported_invoices_refund_to_check
  CHECK (refund_to IS NULL OR refund_to ~ '^[uewp]:[A-Za-z0-9_-]{1,64}$');

ALTER TABLE public.expense_refund_payees DROP CONSTRAINT IF EXISTS expense_refund_payees_person_key_check;
ALTER TABLE public.expense_refund_payees
  ADD CONSTRAINT expense_refund_payees_person_key_check
  CHECK (person_key ~ '^[uewp]:[A-Za-z0-9_-]{1,64}$');

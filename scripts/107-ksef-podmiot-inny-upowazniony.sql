-- 107: KSeF – faktury, w których firma jest „podmiotem innym” (Subject3) albo „podmiotem upoważnionym” (SubjectAuthorized),
-- oraz ustawienia pobierania wybierane w kreatorze podłączenia KSeF (typy faktur i data startu).
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_subject_type_check;
ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_subject_type_check
  CHECK (subject_type IN ('Subject1', 'Subject2', 'Subject3', 'SubjectAuthorized'));
-- Rola firmy w KSeF, gdy faktura przyszła jako podmiot inny / upoważniony (zostaje po przeniesieniu do zakupów)
ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS ksef_role text
  CHECK (ksef_role IS NULL OR ksef_role IN ('Subject3', 'SubjectAuthorized'));
-- NULL = domyślnie (sprzedaż wg trybu fakturowania, zakupy, podmiot inny, upoważniony)
ALTER TABLE public.ksef_integrations ADD COLUMN IF NOT EXISTS sync_subject_types text[];
-- Pobieraj faktury nie starsze niż ta data (NULL = bez ograniczenia)
ALTER TABLE public.ksef_integrations ADD COLUMN IF NOT EXISTS sync_start_date date;

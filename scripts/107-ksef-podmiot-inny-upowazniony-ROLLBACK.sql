-- Cofnięcie 107. Faktury podmiotu innego / upoważnionego nieprzeniesione do zakupów to tylko nagłówki z KSeF
-- (pobiorą się ponownie po ponownym uruchomieniu 107). Przeniesione do zakupów zostają jako zakupy (Subject2).
DELETE FROM public.ksef_imported_invoices WHERE subject_type IN ('Subject3', 'SubjectAuthorized');
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_subject_type_check;
ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_subject_type_check
  CHECK (subject_type IN ('Subject1', 'Subject2'));
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS ksef_role;
ALTER TABLE public.ksef_integrations DROP COLUMN IF EXISTS sync_subject_types;
ALTER TABLE public.ksef_integrations DROP COLUMN IF EXISTS sync_start_date;

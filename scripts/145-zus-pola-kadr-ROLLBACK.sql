-- Cofnięcie 145
DELETE FROM public.zus_registrations WHERE kind = 'zza';
ALTER TABLE public.zus_registrations DROP CONSTRAINT IF EXISTS zus_registrations_kind_check;
ALTER TABLE public.zus_registrations ADD CONSTRAINT zus_registrations_kind_check CHECK (kind IN ('zua', 'zwua'));
ALTER TABLE public.attendance_workers
  DROP COLUMN IF EXISTS zus_pension_right, DROP COLUMN IF EXISTS zus_disability, DROP COLUMN IF EXISTS fp_relief,
  DROP COLUMN IF EXISTS fp_relief_until, DROP COLUMN IF EXISTS other_title, DROP COLUMN IF EXISTS id_doc_type, DROP COLUMN IF EXISTS id_doc_number;
ALTER TABLE public.employees
  DROP COLUMN IF EXISTS zus_pension_right, DROP COLUMN IF EXISTS zus_disability, DROP COLUMN IF EXISTS fp_relief,
  DROP COLUMN IF EXISTS fp_relief_until, DROP COLUMN IF EXISTS id_doc_type, DROP COLUMN IF EXISTS id_doc_number;

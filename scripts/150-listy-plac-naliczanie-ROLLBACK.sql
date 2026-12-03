-- Wycofanie 150
DROP TABLE IF EXISTS public.legal_params;
ALTER TABLE public.payroll_entries DROP COLUMN IF EXISTS details;
ALTER TABLE public.employees
  DROP COLUMN IF EXISTS pit2,
  DROP COLUMN IF EXISTS ppk,
  DROP COLUMN IF EXISTS elevated_costs,
  DROP COLUMN IF EXISTS youth_relief,
  DROP COLUMN IF EXISTS student;

-- Cofnięcie 144
UPDATE public.absences SET absence_type = 'other' WHERE absence_type = 'unexcused';
ALTER TABLE public.absences DROP CONSTRAINT IF EXISTS absences_absence_type_check;
ALTER TABLE public.absences ADD CONSTRAINT absences_absence_type_check
  CHECK (absence_type = ANY (ARRAY['vacation','sick_leave','unpaid','parental','sabbatical','other']));
ALTER TABLE public.zus_client_settings DROP COLUMN IF EXISTS pays_benefits;
ALTER TABLE public.absences
  DROP COLUMN IF EXISTS zla_number,
  DROP COLUMN IF EXISTS zla_letter,
  DROP COLUMN IF EXISTS sick_cause,
  DROP COLUMN IF EXISTS rsa_code,
  DROP COLUMN IF EXISTS pay_rate,
  DROP COLUMN IF EXISTS benefit_base,
  DROP COLUMN IF EXISTS amount,
  DROP COLUMN IF EXISTS paid_by,
  DROP COLUMN IF EXISTS paid_on;

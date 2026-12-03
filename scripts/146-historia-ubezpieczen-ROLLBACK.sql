-- Cofnięcie 146
UPDATE public.absences SET absence_type = 'other' WHERE absence_type IN ('excused_unpaid','maternity','paternity','care','childcare_leave');
ALTER TABLE public.absences DROP CONSTRAINT IF EXISTS absences_absence_type_check;
ALTER TABLE public.absences ADD CONSTRAINT absences_absence_type_check
  CHECK (absence_type = ANY (ARRAY['vacation','sick_leave','unpaid','parental','sabbatical','other','unexcused']));
ALTER TABLE public.employees DROP COLUMN IF EXISTS waiting_exempt;
DROP TABLE IF EXISTS public.insurance_history_requests;
DROP TABLE IF EXISTS public.insurance_periods;

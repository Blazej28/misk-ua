-- ROLLBACK 189: usuwa rejestr umów i aneksów oraz zatwierdzanie szablonów.
-- Pliki PDF i skany umów zostają w dokumentach osób (attendance_worker_documents).
DROP TABLE IF EXISTS public.hr_contract_register;
ALTER TABLE public.hr_contract_templates DROP COLUMN IF EXISTS approved_at;
ALTER TABLE public.hr_contract_templates DROP COLUMN IF EXISTS approved_by;

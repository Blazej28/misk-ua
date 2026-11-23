-- Wycofanie 038. Osoby z nowymi rodzajami umów wracają do wartości sprzed zmiany.
BEGIN;
ALTER TABLE public.attendance_workers DROP CONSTRAINT IF EXISTS attendance_workers_contract_type_check;
ALTER TABLE public.attendance_workers DROP COLUMN IF EXISTS contract_type;

UPDATE public.employees SET contract_type = 'civil_law' WHERE contract_type = 'task_order';
UPDATE public.employees SET contract_type = 'other' WHERE contract_type = 'b2b';
ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS employees_contract_type_check;
ALTER TABLE public.employees ADD CONSTRAINT employees_contract_type_check
  CHECK (contract_type IN ('employment_contract','civil_law','other'));

UPDATE public.employment_contracts SET contract_type = 'other' WHERE contract_type = 'b2b';
ALTER TABLE public.employment_contracts DROP CONSTRAINT IF EXISTS employment_contracts_contract_type_check;
ALTER TABLE public.employment_contracts ADD CONSTRAINT employment_contracts_contract_type_check
  CHECK (contract_type IN ('employment_contract','civil_law','task_order','other'));
COMMIT;

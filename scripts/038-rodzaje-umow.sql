-- 038: rodzaje umów w Kadrach – umowa o pracę, zlecenie, o dzieło, podwykonawca (B2B)
--  * employees / employment_contracts: dopuszcza 'task_order' (o dzieło) i 'b2b'
--  * attendance_workers: nowa kolumna contract_type, istniejące osoby zostają jako zlecenie ('civil_law')
-- Nie zmienia istniejących danych. Wycofanie: scripts/038-rodzaje-umow-ROLLBACK.sql
BEGIN;

ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS employees_contract_type_check;
ALTER TABLE public.employees ADD CONSTRAINT employees_contract_type_check
  CHECK (contract_type IN ('employment_contract','civil_law','task_order','b2b','other'));

ALTER TABLE public.employment_contracts DROP CONSTRAINT IF EXISTS employment_contracts_contract_type_check;
ALTER TABLE public.employment_contracts ADD CONSTRAINT employment_contracts_contract_type_check
  CHECK (contract_type IN ('employment_contract','civil_law','task_order','b2b','other'));

ALTER TABLE public.attendance_workers
  ADD COLUMN IF NOT EXISTS contract_type text NOT NULL DEFAULT 'civil_law';
ALTER TABLE public.attendance_workers DROP CONSTRAINT IF EXISTS attendance_workers_contract_type_check;
ALTER TABLE public.attendance_workers ADD CONSTRAINT attendance_workers_contract_type_check
  CHECK (contract_type IN ('employment_contract','civil_law','task_order','b2b'));

COMMIT;

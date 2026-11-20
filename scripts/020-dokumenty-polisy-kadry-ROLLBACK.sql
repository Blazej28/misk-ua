-- Wycofanie 020. UWAGA: usuwa tabele RAZEM Z DANYMI (pracownicy, listy płac, polisy, dokumenty).
-- Uruchamiać tylko, jeśli tabele są puste albo dane są zbędne. Sprawdzenie przed wycofaniem:
--   SELECT 'documents', count(*) FROM public.documents UNION ALL SELECT 'employees', count(*) FROM public.employees
--   UNION ALL SELECT 'payroll_lists', count(*) FROM public.payroll_lists UNION ALL SELECT 'insurance_policies', count(*) FROM public.insurance_policies;
BEGIN;
DROP TABLE IF EXISTS public.pit_declarations;
DROP TABLE IF EXISTS public.zus_declarations;
DROP TABLE IF EXISTS public.payroll_ai_validations;
DROP TABLE IF EXISTS public.payroll_audit_log;
DROP TABLE IF EXISTS public.payroll_entries;
DROP TABLE IF EXISTS public.payroll_lists;
DROP TABLE IF EXISTS public.hr_alerts;
DROP TABLE IF EXISTS public.hr_documents;
DROP TABLE IF EXISTS public.timesheets;
DROP TABLE IF EXISTS public.absences;
DROP TABLE IF EXISTS public.employment_contracts;
DROP TABLE IF EXISTS public.employees;
DROP TABLE IF EXISTS public.insurance_policies;
DROP TABLE IF EXISTS public.documents;
COMMIT;

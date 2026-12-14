-- Wycofanie 280: usuwa wgrane wydruki рахунку 661 i oznaczenia różnic. Listy płac, rachunki i wyciągi bez zmian.
BEGIN;
DROP TABLE IF EXISTS public.hr_payroll_recon_marks;
DROP TABLE IF EXISTS public.hr_payroll_recon_imports;
COMMIT;

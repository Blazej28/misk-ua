-- Wycofanie 160: usuwa noty, delegacje, protokoły przekazania, wartościowanie stanowisk i rodzaj okresu stażu.
BEGIN;
DROP TABLE IF EXISTS public.accounting_notes;
DROP TABLE IF EXISTS public.business_trips;
DROP TABLE IF EXISTS public.document_handovers;
DROP TABLE IF EXISTS public.job_valuations;
ALTER TABLE public.insurance_periods DROP COLUMN IF EXISTS kind;
ALTER TABLE public.insurance_periods DROP COLUMN IF EXISTS document;
COMMIT;

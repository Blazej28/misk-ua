-- Cofnięcie 109. Pozycje „Faktura za księgowość” (FEE) dodane w panelu biura zostaną usunięte.
DROP TABLE IF EXISTS public.office_saved_views;
DROP TABLE IF EXISTS public.office_status_marks;
DROP TABLE IF EXISTS public.office_client_settings;
DROP TABLE IF EXISTS public.tax_obligation_templates;
ALTER TABLE public.tax_obligations DROP COLUMN IF EXISTS reminder_sent_at;
ALTER TABLE public.tax_obligations DROP COLUMN IF EXISTS client_paid_at;
ALTER TABLE public.tax_obligations DROP COLUMN IF EXISTS client_paid_by;
DELETE FROM public.tax_obligations WHERE tax_type = 'FEE';
ALTER TABLE public.tax_obligations DROP CONSTRAINT IF EXISTS tax_obligations_tax_type_check;
ALTER TABLE public.tax_obligations ADD CONSTRAINT tax_obligations_tax_type_check
  CHECK (tax_type IN ('VAT', 'PIT', 'PIT4', 'CIT', 'ZUS', 'ZUS_SPOLKA', 'PPK', 'OTHER'));

-- Powiązana faktura (10.12.2026): faktura zakupowa / nota może dotyczyć innej faktury zakupowej
-- (np. nota odsetkowa do faktury za ratę leasingu, korekta, dopłata). Karta faktury → „Powiązana faktura”.
-- related_invoice_set_at = null: powiązanie rozpoznane automatycznie z treści; po ręcznym wyborze / „Odłącz” – data zmiany.
ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS related_invoice_id uuid REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS related_invoice_set_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_related ON public.ksef_imported_invoices (related_invoice_id) WHERE related_invoice_id IS NOT NULL;

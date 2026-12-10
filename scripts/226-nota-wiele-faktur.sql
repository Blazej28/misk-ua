-- Nota / korekta dotycząca WIELU faktur (10.12.2026): np. nota odsetkowa za opóźnienia przy dwóch ratach leasingu.
-- Jedna pozycja = dokument (invoice_id) → faktura, której dotyczy (related_invoice_id), z kwotą (np. odsetki)
-- i dniami opóźnienia odczytanymi z pozycji dokumentu. source: 'auto' (rozpoznane z treści) / 'manual'.
CREATE TABLE IF NOT EXISTS public.invoice_relations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL,
  invoice_id uuid NOT NULL REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
  related_invoice_id uuid NOT NULL REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
  amount numeric(14,2),
  days_late integer,
  description text,
  source text NOT NULL DEFAULT 'auto' CHECK (source IN ('auto', 'manual')),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invoice_relations_not_self CHECK (invoice_id <> related_invoice_id),
  CONSTRAINT invoice_relations_unique UNIQUE (invoice_id, related_invoice_id)
);
CREATE INDEX IF NOT EXISTS idx_invoice_relations_related ON public.invoice_relations (related_invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_relations_company ON public.invoice_relations (company_id);
ALTER TABLE public.invoice_relations ENABLE ROW LEVEL SECURITY;

-- Dotychczasowe pojedyncze powiązania (kolumna related_invoice_id) przenosimy do tabeli
INSERT INTO public.invoice_relations (company_id, invoice_id, related_invoice_id, source)
SELECT k.company_id, k.id, k.related_invoice_id, CASE WHEN k.related_invoice_set_at IS NULL THEN 'auto' ELSE 'manual' END
FROM public.ksef_imported_invoices k
WHERE k.related_invoice_id IS NOT NULL
ON CONFLICT (invoice_id, related_invoice_id) DO NOTHING;

-- Wycofanie 034: zakresy FACHOWCY wracają do kategorii (z tym samym id), przypisania wracają do category_id
-- (tylko tam, gdzie kategoria jest pusta). Potem usuwa kolumny scope_id i tabelę invoice_scopes.
BEGIN;

INSERT INTO public.invoice_categories (id, company_id, name, color, sort_order, archived_at, created_at)
SELECT s.id, s.company_id, s.name, s.color, s.sort_order + 90, s.archived_at, s.created_at
FROM public.invoice_scopes s
WHERE NOT EXISTS (
  SELECT 1 FROM public.invoice_categories x
  WHERE x.company_id = s.company_id AND lower(btrim(x.name)) = lower(btrim(s.name))
)
ON CONFLICT DO NOTHING;

UPDATE public.ksef_imported_invoices k SET category_id = k.scope_id
WHERE k.scope_id IS NOT NULL AND k.category_id IS NULL
  AND EXISTS (SELECT 1 FROM public.invoice_categories c WHERE c.id = k.scope_id);
UPDATE public.invoice_line_allocations l SET category_id = l.scope_id
WHERE l.scope_id IS NOT NULL AND l.category_id IS NULL
  AND EXISTS (SELECT 1 FROM public.invoice_categories c WHERE c.id = l.scope_id);

ALTER TABLE public.invoice_line_allocations DROP COLUMN IF EXISTS scope_id;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS scope_id;
DROP TABLE IF EXISTS public.invoice_scopes;

COMMIT;

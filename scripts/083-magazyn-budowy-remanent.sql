-- 083: Magazyn: wydania z przypisania faktur do budów + remanent roczny
--   warehouse_moves.project_id / auto: wydanie liczone automatycznie z przypisania faktury zakupowej
--     (cała faktura na projekt albo pozycja faktury rozbitej na projekty, tabela invoice_line_allocations)
--   warehouse_moves.stocktake_id: korekta stanu wynikająca z zamknięcia remanentu
--   kategoria „Na magazyn” w kategoriach kosztów (towar zostaje na stanie)
--   warehouse_stocktakes + warehouse_stocktake_lines: remanent (spis z natury) na dzień
-- Wymaga 082. Można uruchomić wielokrotnie. Wycofanie: 083-magazyn-budowy-remanent-ROLLBACK.sql
BEGIN;
ALTER TABLE public.warehouse_moves ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL;
ALTER TABLE public.warehouse_moves ADD COLUMN IF NOT EXISTS auto boolean NOT NULL DEFAULT false;
ALTER TABLE public.warehouse_moves ADD COLUMN IF NOT EXISTS stocktake_id uuid;
-- jedna pozycja faktury może mieć przyjęcie i automatyczne wydanie
ALTER TABLE public.warehouse_moves DROP CONSTRAINT IF EXISTS warehouse_moves_ksef_invoice_id_line_no_key;
DROP INDEX IF EXISTS public.warehouse_moves_invoice_line_kind_key;
CREATE UNIQUE INDEX warehouse_moves_invoice_line_kind_key ON public.warehouse_moves(ksef_invoice_id, line_no, kind, auto);
CREATE INDEX IF NOT EXISTS warehouse_moves_project_idx ON public.warehouse_moves(project_id);

CREATE TABLE IF NOT EXISTS public.warehouse_stocktakes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  stocktake_date date NOT NULL DEFAULT current_date,
  title text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);
CREATE INDEX IF NOT EXISTS warehouse_stocktakes_company_idx ON public.warehouse_stocktakes(company_id, stocktake_date);
CREATE TABLE IF NOT EXISTS public.warehouse_stocktake_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stocktake_id uuid NOT NULL REFERENCES public.warehouse_stocktakes(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.warehouse_items(id) ON DELETE CASCADE,
  name text NOT NULL,
  unit text NOT NULL,
  category text,
  expected numeric(14,4) NOT NULL DEFAULT 0,
  counted numeric(14,4),
  unit_price numeric(14,4),
  UNIQUE (stocktake_id, item_id)
);

-- Kategoria kosztu „Na magazyn”: zakup na stan (nie schodzi automatycznie na budowę, nawet gdy faktura ma projekt)
INSERT INTO public.invoice_categories (company_id, name, color, sort_order)
SELECT c.company_id, 'Na magazyn', 'sky', 5
FROM (SELECT DISTINCT company_id FROM public.invoice_categories) c
WHERE NOT EXISTS (SELECT 1 FROM public.invoice_categories x WHERE x.company_id = c.company_id AND lower(x.name) = 'na magazyn');

ALTER TABLE public.warehouse_stocktakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_stocktake_lines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.warehouse_stocktakes, public.warehouse_stocktake_lines FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on warehouse_stocktakes" ON public.warehouse_stocktakes;
CREATE POLICY "Service role full access on warehouse_stocktakes" ON public.warehouse_stocktakes FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on warehouse_stocktake_lines" ON public.warehouse_stocktake_lines;
CREATE POLICY "Service role full access on warehouse_stocktake_lines" ON public.warehouse_stocktake_lines FOR ALL TO service_role USING (true) WITH CHECK (true);
COMMIT;

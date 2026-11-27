-- 082: Magazyn z faktur zakupu (KSeF): każda pozycja towarowa z faktury zakupu to przyjęcie na stan,
-- wydania na budowę / zlecenie wpisywane ręcznie, inwentaryzacja ustawia rzeczywisty stan.
--   warehouse_items: pozycje magazynowe (ten sam produkt = ta sama znormalizowana nazwa z faktury)
--   warehouse_moves: ruchy: in (przyjęcie z faktury), out (wydanie), inventory (korekta z inwentaryzacji, ze znakiem)
--   warehouse_scans: faktury już przejrzane
-- Można uruchomić wielokrotnie. Wycofanie: 082-magazyn-z-faktur-ROLLBACK.sql
BEGIN;
CREATE TABLE IF NOT EXISTS public.warehouse_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  item_key text NOT NULL,
  name text NOT NULL,
  unit text NOT NULL DEFAULT 'szt.',
  category text,
  hidden boolean NOT NULL DEFAULT false,
  min_qty numeric(14,4),
  last_price numeric(14,4),
  last_purchase_at date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, item_key)
);
CREATE TABLE IF NOT EXISTS public.warehouse_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.warehouse_items(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('in', 'out', 'inventory')),
  qty numeric(14,4) NOT NULL,
  move_date date NOT NULL DEFAULT current_date,
  unit_price numeric(14,4),
  ksef_invoice_id uuid,
  line_no integer,
  invoice_number text,
  seller_name text,
  target text,
  note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ksef_invoice_id, line_no)
);
CREATE INDEX IF NOT EXISTS warehouse_moves_item_idx ON public.warehouse_moves(item_id);
CREATE INDEX IF NOT EXISTS warehouse_moves_company_idx ON public.warehouse_moves(company_id, move_date);
CREATE TABLE IF NOT EXISTS public.warehouse_scans (
  ksef_invoice_id uuid PRIMARY KEY,
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  lines integer NOT NULL DEFAULT 0,
  scanned_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS warehouse_scans_company_idx ON public.warehouse_scans(company_id);

ALTER TABLE public.warehouse_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_scans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.warehouse_items, public.warehouse_moves, public.warehouse_scans FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on warehouse_items" ON public.warehouse_items;
CREATE POLICY "Service role full access on warehouse_items" ON public.warehouse_items FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on warehouse_moves" ON public.warehouse_moves;
CREATE POLICY "Service role full access on warehouse_moves" ON public.warehouse_moves FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on warehouse_scans" ON public.warehouse_scans;
CREATE POLICY "Service role full access on warehouse_scans" ON public.warehouse_scans FOR ALL TO service_role USING (true) WITH CHECK (true);
COMMIT;

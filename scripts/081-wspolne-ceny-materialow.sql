-- 081: Wspólna baza cen materiałów i zatwierdzanie cen z faktur (zakładka „Zużycie materiałów”).
--   costing_purchase_links: produkt z faktury (znormalizowana nazwa) → materiał; do jednego ogólnego materiału
--     (np. „Fuga cementowa CG2WA”) może być podpiętych wiele produktów z faktur
--   costing_materials.pending_*: nowa cena z faktury czekająca na „Aktualizuj” / „Pomiń” (stare oferty i faktury bez zmian)
--   costing_materials.last_purchase_ref: ostatni zakup, o którym już zdecydowano
--   ogólne grunty dla FACHOWCY sp. z o.o. (ceny: propozycje AI, na czerwono)
-- Można uruchomić wielokrotnie. Wycofanie: 081-wspolne-ceny-materialow-ROLLBACK.sql
BEGIN;
ALTER TABLE public.costing_materials ADD COLUMN IF NOT EXISTS pending_price numeric(12,2);
ALTER TABLE public.costing_materials ADD COLUMN IF NOT EXISTS pending_ref text;
ALTER TABLE public.costing_materials ADD COLUMN IF NOT EXISTS pending_note text;
ALTER TABLE public.costing_materials ADD COLUMN IF NOT EXISTS pending_at timestamptz;
ALTER TABLE public.costing_materials ADD COLUMN IF NOT EXISTS pending_invoice_id uuid;
ALTER TABLE public.costing_materials ADD COLUMN IF NOT EXISTS last_purchase_ref text;

CREATE TABLE IF NOT EXISTS public.costing_purchase_links (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  purchase_key text NOT NULL,
  material_id uuid NOT NULL REFERENCES public.costing_materials(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, purchase_key)
);
CREATE INDEX IF NOT EXISTS costing_purchase_links_material_idx ON public.costing_purchase_links(material_id);
ALTER TABLE public.costing_purchase_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.costing_purchase_links FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on costing_purchase_links" ON public.costing_purchase_links;
CREATE POLICY "Service role full access on costing_purchase_links" ON public.costing_purchase_links FOR ALL TO service_role USING (true) WITH CHECK (true);

-- dotychczasowe powiązania (079: jeden produkt = jeden materiał)
INSERT INTO public.costing_purchase_links (company_id, purchase_key, material_id)
SELECT company_id, purchase_key, id FROM public.costing_materials WHERE purchase_key IS NOT NULL
ON CONFLICT (company_id, purchase_key) DO NOTHING;

DO $$
DECLARE
  cid text;
BEGIN
  SELECT id INTO cid FROM public.companies WHERE regexp_replace(coalesce(nip, ''), '\D', '', 'g') = '6040226558' LIMIT 1;
  IF cid IS NULL THEN RETURN; END IF;
  INSERT INTO public.costing_materials (company_id, name, brand, package_qty, unit, price_net, category, source, proposal, note, sort)
  SELECT cid, v.name, '—', v.qty, v.unit, v.price, 'Grunty', 'ai', true, 'cena: propozycja AI (typowa cena hurtowa netto); 081', v.sort FROM (VALUES
    ('Grunt głęboko penetrujący (10 l)', 10, 'l', 55.00, 120),
    ('Grunt do elewacji pod tynk cienkowarstwowy (10 l)', 10, 'l', 120.00, 121),
    ('Grunt pod farby (5 l)', 5, 'l', 45.00, 122)
  ) AS v(name, qty, unit, price, sort)
  WHERE NOT EXISTS (SELECT 1 FROM public.costing_materials x WHERE x.company_id = cid AND x.name = v.name);
END $$;
COMMIT;

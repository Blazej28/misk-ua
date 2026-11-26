-- 077: Zużycie materiałów pomocniczych (zakładka przy cenniku) i propozycje stawek robocizny, na razie tylko FACHOWCY sp. z o.o. (NIP 6040226558).
--   costing_materials: materiały pomocnicze (opakowanie, cena netto za opakowanie), proposal = propozycja AI do sprawdzenia
--   costing_kits + costing_kit_items: zestawy dla rodzajów prac (np. płytki = grunt + klej + fuga + krzyżyki), zużycie na j.m. i zapas %
--   invoice_products.kit_id: zestaw przypisany do pozycji cennika (materiał pomocniczy pozycji liczony z zestawu)
--   invoice_products.cost_labor_proposal / cost_labor_note: robocizna zaproponowana przez AI (na czerwono, dopóki ktoś nie zatwierdzi)
--   dane startowe: Kalkulator Agnieszki (arkusz GLAZURA) + propozycje AI; ściany działowe Rigips (normy z kart systemowych 3.40.01/011/02/03);
--   dla tarasu (brak robocizny) propozycja stawki
-- Można uruchomić wielokrotnie. Wycofanie: 077-zuzycie-materialow-fachowcy-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.costing_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  brand text,
  package_qty numeric(12,4) NOT NULL DEFAULT 1,
  unit text NOT NULL DEFAULT 'kg',
  price_net numeric(12,2) NOT NULL DEFAULT 0,
  category text,
  source text NOT NULL DEFAULT 'user',
  proposal boolean NOT NULL DEFAULT false,
  note text,
  sort integer NOT NULL DEFAULT 0,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS costing_materials_company_idx ON public.costing_materials(company_id);

CREATE TABLE IF NOT EXISTS public.costing_kits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  unit text NOT NULL DEFAULT 'm²',
  category text,
  note text,
  source_url text,
  sort integer NOT NULL DEFAULT 0,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS costing_kits_company_idx ON public.costing_kits(company_id);

CREATE TABLE IF NOT EXISTS public.costing_kit_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kit_id uuid NOT NULL REFERENCES public.costing_kits(id) ON DELETE CASCADE,
  material_id uuid NOT NULL REFERENCES public.costing_materials(id) ON DELETE CASCADE,
  consumption numeric(12,4) NOT NULL DEFAULT 0,
  reserve_pct numeric(7,2) NOT NULL DEFAULT 10,
  role text NOT NULL DEFAULT 'aux',
  source text NOT NULL DEFAULT 'user',
  proposal boolean NOT NULL DEFAULT false,
  note text,
  sort integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS costing_kit_items_kit_idx ON public.costing_kit_items(kit_id);

ALTER TABLE public.invoice_products ADD COLUMN IF NOT EXISTS kit_id uuid REFERENCES public.costing_kits(id) ON DELETE SET NULL;
ALTER TABLE public.invoice_products ADD COLUMN IF NOT EXISTS cost_labor_proposal boolean NOT NULL DEFAULT false;
ALTER TABLE public.invoice_products ADD COLUMN IF NOT EXISTS cost_labor_note text;

ALTER TABLE public.costing_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.costing_kits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.costing_kit_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.costing_materials, public.costing_kits, public.costing_kit_items FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on costing_materials" ON public.costing_materials;
CREATE POLICY "Service role full access on costing_materials" ON public.costing_materials FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on costing_kits" ON public.costing_kits;
CREATE POLICY "Service role full access on costing_kits" ON public.costing_kits FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on costing_kit_items" ON public.costing_kit_items;
CREATE POLICY "Service role full access on costing_kit_items" ON public.costing_kit_items FOR ALL TO service_role USING (true) WITH CHECK (true);

DO $$
DECLARE
  cid text;
  kid uuid;
BEGIN
  SELECT id INTO cid FROM public.companies WHERE regexp_replace(coalesce(nip, ''), '\D', '', 'g') = '6040226558' LIMIT 1;
  IF cid IS NULL THEN RETURN; END IF;

  -- Materiały: z Kalkulatora (source='kalkulator') i propozycje AI (source='ai', proposal=true)
  INSERT INTO public.costing_materials (company_id, name, brand, package_qty, unit, price_net, category, source, proposal, note, sort)
  SELECT cid, v.name, v.brand, v.qty, v.unit, v.price, v.category, v.source, v.source = 'ai', v.note, v.sort FROM (VALUES
    ('Klej elastyczny C2TE (płytki do 60x60)', 'Optoflex Elastic', 25, 'kg', 28.5, 'Kleje', 'kalkulator', NULL, 1),
    ('Klej wysokoelastyczny C2TE S1 (wielki format)', 'Optoflex Superelastic', 25, 'kg', 49.0, 'Kleje', 'kalkulator', NULL, 2),
    ('Klej do kamienia naturalnego', 'Optoflex Marmi 30', 25, 'kg', 96.0, 'Kleje', 'kalkulator', NULL, 3),
    ('Klej C2TE', 'Kraisel Expert 2', 25, 'kg', 33.33, 'Kleje', 'kalkulator', 'zużycie ok. 1,3 kg/m² na 1 mm', 4),
    ('Klej C2TE S1', 'Kraisel Expert 3', 25, 'kg', 40.22, 'Kleje', 'kalkulator', 'zużycie ok. 1,3 kg/m² na 1 mm', 5),
    ('Klej C1T (płytki do 30x30)', 'Weber 412', 25, 'kg', 23.5, 'Kleje', 'kalkulator', NULL, 6),
    ('Klej / fuga epoksydowa 2K', 'Mapei Kerapoxy', 10, 'kg', 520.0, 'Kleje', 'ai', NULL, 7),
    ('Klej montażowy (kartusz 290 ml)', '—', 0.29, 'l', 28.0, 'Kleje', 'ai', NULL, 8),
    ('Grunt pod płytki', 'BAT', 10, 'l', 44.0, 'Grunty', 'kalkulator', NULL, 9),
    ('Grunt uniwersalny', 'Atlas Uni-Grunt', 10, 'l', 61.93, 'Grunty', 'kalkulator', NULL, 10),
    ('Grunt kontaktowy (podłoża gładkie, stare płytki)', 'Mapei Eco Prim Grip', 5, 'kg', 135.0, 'Grunty', 'ai', NULL, 11),
    ('Fuga cementowa CG2WA', 'Mapei Ultracolor Plus', 5, 'kg', 52.5, 'Fugi', 'kalkulator', NULL, 12),
    ('Silikon sanitarny (kartusz 310 ml)', 'Mapei Mapesil AC', 0.31, 'l', 29.5, 'Silikony', 'kalkulator', NULL, 13),
    ('Silikon do kamienia (kartusz 310 ml)', 'Mapei Mapesil LM', 0.31, 'l', 48.0, 'Silikony', 'ai', NULL, 14),
    ('Klipsy systemu poziomowania', '—', 100, 'szt.', 5.0, 'Akcesoria', 'kalkulator', NULL, 15),
    ('Krzyżyki dystansowe 2–3 mm', '—', 250, 'szt.', 6.0, 'Akcesoria', 'ai', NULL, 16),
    ('Sznur dylatacyjny Ø6 mm', 'Mapei Mapefoam', 550, 'mb', 85.0, 'Akcesoria', 'ai', NULL, 17),
    ('Kołki z wkrętami', '—', 100, 'szt.', 25.0, 'Akcesoria', 'ai', NULL, 18),
    ('Folia w płynie (hydroizolacja 1K)', 'Mapei Mapegum WPS', 5, 'kg', 125.0, 'Hydroizolacje', 'ai', NULL, 19),
    ('Hydroizolacja elastyczna 2K (komplet)', 'Mapei Mapelastic', 32, 'kg', 390.0, 'Hydroizolacje', 'ai', NULL, 20),
    ('Taśma uszczelniająca', 'Mapei Mapeband', 10, 'mb', 95.0, 'Hydroizolacje', 'ai', NULL, 21),
    ('Narożnik uszczelniający', 'Mapei Mapeband', 1, 'szt.', 9.5, 'Hydroizolacje', 'ai', NULL, 22),
    ('Masa samopoziomująca 3–30 mm', 'Mapei Ultraplan / Weber 4150', 25, 'kg', 62.0, 'Wylewki i farby', 'ai', 'zużycie ok. 1,6 kg/m² na 1 mm', 23),
    ('Farba do betonu i posadzek', 'Pilbet', 5, 'l', 140.0, 'Wylewki i farby', 'ai', NULL, 24),
    ('Podstawka tarasowa regulowana', '—', 1, 'szt.', 6.5, 'Tarasy', 'ai', NULL, 25)
  ) AS v(name, brand, qty, unit, price, category, source, note, sort)
  WHERE NOT EXISTS (SELECT 1 FROM public.costing_materials x WHERE x.company_id = cid AND x.name = v.name);

  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Płytki do 30x30 (klej, paca 6 mm)') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Płytki do 30x30 (klej, paca 6 mm)', 'm²', 'Płytki', 'grunt + klej + fuga + krzyżyki; silikon w osobnej pozycji', 1) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Grunt pod płytki', 0.1, 10, 'kalkulator', 1),
      ('Klej elastyczny C2TE (płytki do 60x60)', 2.6, 10, 'kalkulator', 2),
      ('Fuga cementowa CG2WA', 0.2, 10, 'kalkulator', 3),
      ('Krzyżyki dystansowe 2–3 mm', 11, 10, 'ai', 4)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Płytki 60x60 (klej, paca 8 mm, klipsy)') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Płytki 60x60 (klej, paca 8 mm, klipsy)', 'm²', 'Płytki', 'grunt + klej + fuga + klipsy', 2) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Grunt pod płytki', 0.1, 10, 'kalkulator', 1),
      ('Klej elastyczny C2TE (płytki do 60x60)', 3.8, 10, 'kalkulator', 2),
      ('Fuga cementowa CG2WA', 0.1, 10, 'kalkulator', 3),
      ('Klipsy systemu poziomowania', 10, 10, 'kalkulator', 4)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Płytki 120x60 (klej S1, paca 10 mm, klipsy)') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Płytki 120x60 (klej S1, paca 10 mm, klipsy)', 'm²', 'Płytki', 'grunt + klej wysokoelastyczny + fuga + klipsy', 3) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Grunt pod płytki', 0.1, 10, 'kalkulator', 1),
      ('Klej wysokoelastyczny C2TE S1 (wielki format)', 4.5, 10, 'kalkulator', 2),
      ('Fuga cementowa CG2WA', 0.1, 10, 'kalkulator', 3),
      ('Klipsy systemu poziomowania', 12, 10, 'kalkulator', 4)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Kamień naturalny (klej do kamienia, paca 8 mm)') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Kamień naturalny (klej do kamienia, paca 8 mm)', 'm²', 'Płytki', NULL, 4) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Grunt pod płytki', 0.1, 10, 'kalkulator', 1),
      ('Klej do kamienia naturalnego', 3.8, 10, 'kalkulator', 2),
      ('Fuga cementowa CG2WA', 0.15, 10, 'ai', 3)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Biegi schodowe, płytka ryflowana (pełne podklejenie)') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Biegi schodowe, płytka ryflowana (pełne podklejenie)', 'm²', 'Płytki', 'klej na płytkę i podłoże (bez pustek pod stopniem)', 5) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Grunt pod płytki', 0.15, 10, 'ai', 1),
      ('Klej wysokoelastyczny C2TE S1 (wielki format)', 5.0, 10, 'ai', 2),
      ('Fuga cementowa CG2WA', 0.2, 10, 'ai', 3),
      ('Krzyżyki dystansowe 2–3 mm', 8, 10, 'ai', 4)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Cokoliki z płytek (h 8–10 cm)') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Cokoliki z płytek (h 8–10 cm)', 'mb', 'Płytki', 'silikon w osobnej pozycji', 6) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Grunt pod płytki', 0.02, 10, 'ai', 1),
      ('Klej elastyczny C2TE (płytki do 60x60)', 0.4, 10, 'ai', 2),
      ('Fuga cementowa CG2WA', 0.03, 10, 'ai', 3)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Silikonowanie (spoina ok. 5 mm)') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Silikonowanie (spoina ok. 5 mm)', 'mb', 'Silikony i dylatacje', NULL, 7) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Silikon sanitarny (kartusz 310 ml)', 0.016, 10, 'kalkulator', 1)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Dylatacja silikonem ze sznurem') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Dylatacja silikonem ze sznurem', 'mb', 'Silikony i dylatacje', NULL, 8) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Sznur dylatacyjny Ø6 mm', 1.05, 5, 'ai', 1),
      ('Silikon sanitarny (kartusz 310 ml)', 0.03, 10, 'ai', 2)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Hydroizolacja 2 warstwy (folia w płynie)') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Hydroizolacja 2 warstwy (folia w płynie)', 'm²', 'Hydroizolacje', NULL, 9) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Grunt pod płytki', 0.15, 10, 'ai', 1),
      ('Folia w płynie (hydroizolacja 1K)', 1.2, 10, 'ai', 2)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Taśma uszczelniająca (wywinięcia, naroża)') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Taśma uszczelniająca (wywinięcia, naroża)', 'mb', 'Hydroizolacje', NULL, 10) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Taśma uszczelniająca', 1.05, 5, 'ai', 1),
      ('Narożnik uszczelniający', 0.25, 0, 'ai', 2)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Wylewka samopoziomująca 5 mm + farba do betonu') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Wylewka samopoziomująca 5 mm + farba do betonu', 'm²', 'Wylewki', NULL, 11) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Grunt pod płytki', 0.15, 10, 'ai', 1),
      ('Masa samopoziomująca 3–30 mm', 8.0, 10, 'ai', 2),
      ('Farba do betonu i posadzek', 0.25, 10, 'ai', 3)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Okładzina na kleju epoksydowym (windy)') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Okładzina na kleju epoksydowym (windy)', 'm²', 'Płytki', NULL, 12) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Klej / fuga epoksydowa 2K', 3.5, 10, 'ai', 1)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Płyty tarasowe na podstawkach 60x60') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Płyty tarasowe na podstawkach 60x60', 'm²', 'Tarasy', NULL, 13) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Podstawka tarasowa regulowana', 4.5, 5, 'ai', 1)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Montaż ramki wycieraczki') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, sort) VALUES (cid, 'Montaż ramki wycieraczki', 'szt.', 'Wycieraczki', NULL, 14) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, proposal, source, sort)
    SELECT kid, m.id, v.c, v.r, v.s = 'ai', v.s, v.sort FROM (VALUES
      ('Klej montażowy (kartusz 290 ml)', 0.1, 10, 'ai', 1),
      ('Kołki z wkrętami', 8, 10, 'ai', 2)
    ) AS v(name, c, r, s, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;

  -- Ściany działowe Rigips: materiały (ceny = propozycje AI) i normy z kart systemowych producenta (do weryfikacji)
  INSERT INTO public.costing_materials (company_id, name, brand, package_qty, unit, price_net, category, source, proposal, note, sort)
  SELECT cid, v.name, v.brand, v.qty, v.unit, v.price, v.category, 'ai', true, 'cena: propozycja AI (typowa cena hurtowa netto)', v.sort FROM (VALUES
    ('Płyta g-k Rigips PRO 12,5 mm (1,2 × 2,6 m)', 'Rigips', 3.12, 'm²', 31.0, 'Ściany g-k', 100),
    ('Profil CW 50 (3 m)', 'Rigips', 3, 'mb', 15.5, 'Ściany g-k', 101),
    ('Profil CW 75 (3 m)', 'Rigips', 3, 'mb', 19.5, 'Ściany g-k', 102),
    ('Profil CW 100 (3 m)', 'Rigips', 3, 'mb', 24.0, 'Ściany g-k', 103),
    ('Profil UW 50 (3 m)', 'Rigips', 3, 'mb', 12.5, 'Ściany g-k', 104),
    ('Profil UW 75 (3 m)', 'Rigips', 3, 'mb', 15.5, 'Ściany g-k', 105),
    ('Profil UW 100 (3 m)', 'Rigips', 3, 'mb', 19.5, 'Ściany g-k', 106),
    ('Wkręty TN 25 (1000 szt.)', 'Rigips', 1000, 'szt.', 45.0, 'Ściany g-k', 107),
    ('Kołki szybkiego montażu ø6 (100 szt.)', '—', 100, 'szt.', 22.0, 'Ściany g-k', 108),
    ('Taśma uszczelniająca 50 mm (30 m)', 'Rigips', 30, 'mb', 18.0, 'Ściany g-k', 109),
    ('Taśma uszczelniająca 70 mm (30 m)', 'Rigips', 30, 'mb', 22.0, 'Ściany g-k', 110),
    ('Taśma uszczelniająca 95 mm (30 m)', 'Rigips', 30, 'mb', 27.0, 'Ściany g-k', 111),
    ('Masa szpachlowa do spoin Rigips VARIO (25 kg)', 'Rigips', 25, 'kg', 95.0, 'Ściany g-k', 112),
    ('Taśma spoinowa papierowa (150 m)', 'Rigips', 150, 'mb', 22.0, 'Ściany g-k', 113),
    ('Masa finiszowa ProMix Finish Plus (20 kg)', 'Rigips', 20, 'kg', 80.0, 'Ściany g-k', 114),
    ('Wełna mineralna 50 mm (Isover Aku-Płyta)', 'Isover', 7.2, 'm²', 62.0, 'Ściany g-k', 115)
  ) AS v(name, brand, qty, unit, price, category, sort)
  WHERE NOT EXISTS (SELECT 1 FROM public.costing_materials x WHERE x.company_id = cid AND x.name = v.name);
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Ściana działowa Rigips 3.40.01: CW 50, 1 × 12,5 mm obustronnie, wełna 50 mm') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, source_url, sort) VALUES (cid, 'Ściana działowa Rigips 3.40.01: CW 50, 1 × 12,5 mm obustronnie, wełna 50 mm', 'm²', 'Ściany działowe Rigips', 'Ściana 75 mm, wys. do 3,25 m, Rw 44 dB. Normy z karty systemowej Rigips 3.40.01 (nie zawierają odpadów, zapas dodany osobno). Wg producenta, do weryfikacji.', 'https://www.rigips.pl/system/sciany-dzialowe/3_40_01', 50) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, role, source, proposal, note, sort)
    SELECT kid, m.id, v.c, 10, v.role, 'producent', true, 'karta systemowa Rigips 3.40.01', v.sort FROM (VALUES
      ('Płyta g-k Rigips PRO 12,5 mm (1,2 × 2,6 m)', 2.0, 'base', 1),
      ('Profil CW 50 (3 m)', 1.8, 'base', 2),
      ('Profil UW 50 (3 m)', 0.7, 'base', 3),
      ('Wełna mineralna 50 mm (Isover Aku-Płyta)', 1.0, 'base', 4),
      ('Wkręty TN 25 (1000 szt.)', 24, 'aux', 5),
      ('Kołki szybkiego montażu ø6 (100 szt.)', 1.5, 'aux', 6),
      ('Taśma uszczelniająca 50 mm (30 m)', 1.1, 'aux', 7),
      ('Masa szpachlowa do spoin Rigips VARIO (25 kg)', 0.5, 'aux', 8),
      ('Taśma spoinowa papierowa (150 m)', 2.8, 'aux', 9),
      ('Masa finiszowa ProMix Finish Plus (20 kg)', 0.2, 'aux', 10)
    ) AS v(name, c, role, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Ściana działowa Rigips 3.40.011: CW 50 co 40 cm, 1 × 12,5 mm obustronnie, wełna 50 mm') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, source_url, sort) VALUES (cid, 'Ściana działowa Rigips 3.40.011: CW 50 co 40 cm, 1 × 12,5 mm obustronnie, wełna 50 mm', 'm²', 'Ściany działowe Rigips', 'Ściana 75 mm, wys. do 4,25 m. Normy z karty systemowej Rigips 3.40.011 (nie zawierają odpadów, zapas dodany osobno). Wg producenta, do weryfikacji.', 'https://www.rigips.pl/system/sciany-dzialowe/3_40_011', 51) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, role, source, proposal, note, sort)
    SELECT kid, m.id, v.c, 10, v.role, 'producent', true, 'karta systemowa Rigips 3.40.011', v.sort FROM (VALUES
      ('Płyta g-k Rigips PRO 12,5 mm (1,2 × 2,6 m)', 2.0, 'base', 1),
      ('Profil CW 50 (3 m)', 2.7, 'base', 2),
      ('Profil UW 50 (3 m)', 0.7, 'base', 3),
      ('Wełna mineralna 50 mm (Isover Aku-Płyta)', 1.0, 'base', 4),
      ('Wkręty TN 25 (1000 szt.)', 36, 'aux', 5),
      ('Kołki szybkiego montażu ø6 (100 szt.)', 1.5, 'aux', 6),
      ('Taśma uszczelniająca 50 mm (30 m)', 1.1, 'aux', 7),
      ('Masa szpachlowa do spoin Rigips VARIO (25 kg)', 0.5, 'aux', 8),
      ('Taśma spoinowa papierowa (150 m)', 2.8, 'aux', 9),
      ('Masa finiszowa ProMix Finish Plus (20 kg)', 0.2, 'aux', 10)
    ) AS v(name, c, role, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Ściana działowa Rigips 3.40.02: CW 75, 1 × 12,5 mm obustronnie, wełna 50 mm') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, source_url, sort) VALUES (cid, 'Ściana działowa Rigips 3.40.02: CW 75, 1 × 12,5 mm obustronnie, wełna 50 mm', 'm²', 'Ściany działowe Rigips', 'Ściana 100 mm, wys. do 4,5 m, Rw 46 dB. Normy z karty systemowej Rigips 3.40.02 (nie zawierają odpadów, zapas dodany osobno). Wg producenta, do weryfikacji.', 'https://www.rigips.pl/system/sciany-dzialowe/3_40_02', 52) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, role, source, proposal, note, sort)
    SELECT kid, m.id, v.c, 10, v.role, 'producent', true, 'karta systemowa Rigips 3.40.02', v.sort FROM (VALUES
      ('Płyta g-k Rigips PRO 12,5 mm (1,2 × 2,6 m)', 2.0, 'base', 1),
      ('Profil CW 75 (3 m)', 1.8, 'base', 2),
      ('Profil UW 75 (3 m)', 0.7, 'base', 3),
      ('Wełna mineralna 50 mm (Isover Aku-Płyta)', 1.0, 'base', 4),
      ('Wkręty TN 25 (1000 szt.)', 24, 'aux', 5),
      ('Kołki szybkiego montażu ø6 (100 szt.)', 1.5, 'aux', 6),
      ('Taśma uszczelniająca 70 mm (30 m)', 1.1, 'aux', 7),
      ('Masa szpachlowa do spoin Rigips VARIO (25 kg)', 0.5, 'aux', 8),
      ('Taśma spoinowa papierowa (150 m)', 2.8, 'aux', 9),
      ('Masa finiszowa ProMix Finish Plus (20 kg)', 0.2, 'aux', 10)
    ) AS v(name, c, role, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.costing_kits WHERE company_id = cid AND name = 'Ściana działowa Rigips 3.40.03: CW 100, 1 × 12,5 mm obustronnie, wełna 50 mm') THEN
    INSERT INTO public.costing_kits (company_id, name, unit, category, note, source_url, sort) VALUES (cid, 'Ściana działowa Rigips 3.40.03: CW 100, 1 × 12,5 mm obustronnie, wełna 50 mm', 'm²', 'Ściany działowe Rigips', 'Ściana 125 mm, wys. do 5,0 m, Rw 46 dB. Normy z karty systemowej Rigips 3.40.03 (nie zawierają odpadów, zapas dodany osobno). Wg producenta, do weryfikacji.', 'https://www.rigips.pl/system/sciany-dzialowe/3_40_03', 53) RETURNING id INTO kid;
    INSERT INTO public.costing_kit_items (kit_id, material_id, consumption, reserve_pct, role, source, proposal, note, sort)
    SELECT kid, m.id, v.c, 10, v.role, 'producent', true, 'karta systemowa Rigips 3.40.03', v.sort FROM (VALUES
      ('Płyta g-k Rigips PRO 12,5 mm (1,2 × 2,6 m)', 2.0, 'base', 1),
      ('Profil CW 100 (3 m)', 1.8, 'base', 2),
      ('Profil UW 100 (3 m)', 0.7, 'base', 3),
      ('Wełna mineralna 50 mm (Isover Aku-Płyta)', 1.0, 'base', 4),
      ('Wkręty TN 25 (1000 szt.)', 24, 'aux', 5),
      ('Kołki szybkiego montażu ø6 (100 szt.)', 1.5, 'aux', 6),
      ('Taśma uszczelniająca 95 mm (30 m)', 1.1, 'aux', 7),
      ('Masa szpachlowa do spoin Rigips VARIO (25 kg)', 0.5, 'aux', 8),
      ('Taśma spoinowa papierowa (150 m)', 2.8, 'aux', 9),
      ('Masa finiszowa ProMix Finish Plus (20 kg)', 0.2, 'aux', 10)
    ) AS v(name, c, role, sort) JOIN public.costing_materials m ON m.company_id = cid AND m.name = v.name;
  END IF;


  -- Taras: brak robocizny w arkuszu → propozycja AI (na czerwono do zatwierdzenia), materiał pomocniczy z zestawu podstawek.
  -- Cena netto w cenniku (350 zł) zostaje, dopóki ktoś nie zatwierdzi robocizny.
  UPDATE public.invoice_products p
  SET cost_labor = 120,
      cost_labor_proposal = true,
      cost_labor_note = 'Propozycja AI: typowa stawka za układanie płyt gres 2 cm na podstawkach regulowanych (rynek ok. 90–150 zł/m² robocizny). Sprawdź.',
      kit_id = k.id,
      cost_aux_material = 30.7125,
      cost_base_material = coalesce(p.cost_base_material, 0),
      updated_at = now()
  FROM public.costing_kits k
  WHERE p.company_id = cid
    AND k.company_id = cid
    AND k.name = 'Płyty tarasowe na podstawkach 60x60'
    AND p.name = 'Ułożenie płyt gresowych gr. 2cm na podstawkach systemowych - tarasy - płytka szara XXX, wym. 60 cm x 60 cm'
    AND p.cost_labor IS NULL;
END $$;

COMMIT;

-- 076: Kalkulacja cen pozycji ofert z kosztów (cennik robocizny), na razie tylko FACHOWCY sp. z o.o. (NIP 6040226558).
--   offer_costing_settings: włączenie kalkulacji dla firmy + domyślne procenty (straty i transport, koszty stałe, zysk)
--   invoice_products.cost_*: składniki pozycji cennika (materiał podstawowy, pomocniczy, robocizna) za jednostkę
--   sales_offers.costing: procenty i tryb kalkulacji zapisane w ofercie
--   import cennika z arkusza „Zestawienie cen robocizny” (cena netto = wzór z arkusza przy 10% / 32% / 15%)
-- Można uruchomić wielokrotnie. Wycofanie: 076-kalkulacja-cen-fachowcy-ROLLBACK.sql
BEGIN;

ALTER TABLE public.invoice_products ADD COLUMN IF NOT EXISTS cost_base_material numeric(15,4);
ALTER TABLE public.invoice_products ADD COLUMN IF NOT EXISTS cost_aux_material numeric(15,4);
ALTER TABLE public.invoice_products ADD COLUMN IF NOT EXISTS cost_labor numeric(15,4);
ALTER TABLE public.sales_offers ADD COLUMN IF NOT EXISTS costing jsonb;

CREATE TABLE IF NOT EXISTS public.offer_costing_settings (
  company_id text PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  waste_pct numeric(7,2) NOT NULL DEFAULT 10,
  overhead_pct numeric(7,2) NOT NULL DEFAULT 32,
  profit_pct numeric(7,2) NOT NULL DEFAULT 15,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.offer_costing_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.offer_costing_settings FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on offer_costing_settings" ON public.offer_costing_settings;
CREATE POLICY "Service role full access on offer_costing_settings"
  ON public.offer_costing_settings FOR ALL TO service_role USING (true) WITH CHECK (true);

INSERT INTO public.offer_costing_settings (company_id)
SELECT id FROM public.companies WHERE regexp_replace(coalesce(nip, ''), '\D', '', 'g') = '6040226558'
ON CONFLICT (company_id) DO NOTHING;

INSERT INTO public.invoice_products (company_id, name, kind, unit, net_price, vat_rate, currency, active, category, cost_base_material, cost_aux_material, cost_labor)
SELECT c.id, v.name, 'service', v.unit, v.net_price, '23', 'PLN', true, v.category, v.base, v.aux, v.labor
FROM public.companies c
CROSS JOIN (VALUES
  ('Wykonanie okładzin posadzkowych na korytarzach, spocznikach klatki schodowej z płytki XXX mat. 1200 x 600mm. (Powierzchnia wycieraczek mieszkaniowych wyjęta z ilości.) wraz z gruntowaniem i fugą', 'm²', 158.18, 'Roboty kafelkarskie', 0.0, 22.0, 80.0),
  ('Wykonanie okładzin posadzkowych pod wycieraczkami mieszkaniowymi z płytki XXX mat.z odpadów wraz z gruntowaniem i fugą', 'm²', 173.36, 'Roboty kafelkarskie', 0.0, 22.0, 90.0),
  ('Wykonanie wylewki samopoziomującej wraz z pomalowaniem farbą do betonu typu pilbet w kolorze płytki pod wycieraczkami mieszkaniowymi', 'm²', 63.52, 'Roboty kafelkarskie', 0.0, 6.2234, 35.0),
  ('Wykonanie okładzin biegów schodowych z płytki ryflowanej XXX .(głębokość stopnia 280mm x wysokość stopnia 170mm) wraz z fugą', 'm²', 306.33, 'Roboty kafelkarskie', 0.0, 38, 160.0),
  ('Wykonanie dylatacji biegów klatki schodowej oraz progu windy - silikonem pod kolor płytki XXX', 'mb', 31.12, 'Roboty kafelkarskie', 0.0, 5.0, 15.0),
  ('Wykonanie cokolików wpuszczanych (zlicowanych z płaszczyną ściany) z płytki XXX mat. na biegach klatek schodowych wraz z fugą h=8cm', 'mb', 50.68, 'Roboty kafelkarskie', 0.0, 12.1667, 20.0),
  ('Wykonanie cokolików wpuszczanych z płytki XXX mat. na biegach klatek schodowych wraz z fugą', 'mb', 58.27, 'Roboty kafelkarskie', 0.0, 12.1667, 25.0),
  ('Wycieraczki przed mieszkaniami 800x400mm - montaż ramki, wycieraczka typu Polentex Combi Junior grubości 12mm kolor antracyt', 'szt.', 138.14, 'Roboty kafelkarskie', 0.0, 10.0, 80.0),
  ('Wycieraczki duże w wiatrołapach 1200x1200mm- montaż ramki, przygotowanie podłoża z płytek pod wycieraczkę oraz wycieraczka szczotka+podwójny ryps , kolor antracyt', 'szt.', 244.4, 'Roboty kafelkarskie', 0.0, 10.0, 150.0),
  ('Wykonanie okładziny podłogowej w windach - na kleju żywicznym epoksydowym bez cokołów - płytka XXX.', 'm²', 171.53, 'Roboty kafelkarskie', 0.0, 30.0, 80.0),
  ('Silikonowanie cokolików korytarzy i biegów schodowych', 'mb', 11.95, 'Roboty kafelkarskie', 0.0, 1.7, 6.0),
  ('Wykonanie 2 warstw izolacji przeciwwodnej w płynie w pomieszczeniach technicznych', 'm²', 63.76, 'Pomieszczenia techniczne', 20.0, 0.0, 20.0),
  ('Wywinięcia taśm/bandaży izolacyjnej na ściany pom. technicznych', 'mb', 24.29, 'Pomieszczenia techniczne', 0.0, 10.0, 5.0),
  ('Wykonanie okładzin posadzkowych z gresu technicznego w pomieszczeniach piwnicznych', 'm²', 158.18, 'Pomieszczenia techniczne', 0.0, 22.0, 80.0),
  ('Wykonanie cokolików z gresu technicznego (h=10cm) w pom. piwnicznych', 'mb', 65.29, 'Pomieszczenia techniczne', 8.75, 12.1667, 20.0),
  ('Ułożenie płyt gresowych gr. 2cm na podstawkach systemowych - tarasy - płytka szara XXX, wym. 60 cm x 60 cm', 'm²', 350.0, 'Balkony i tarasy', NULL, NULL, NULL),
  ('Wykonanie okładzin progów balkonowych z płytki gresowej szarej (dokładny kolor do uzgodnienia) (głębokość stopnia 180mm x wysokość stopnia 120mm)', 'mb', 191.02, 'Balkony i tarasy', 25.0, 16.6667, 80.0)
) AS v(name, unit, net_price, category, base, aux, labor)
WHERE regexp_replace(coalesce(c.nip, ''), '\D', '', 'g') = '6040226558'
  AND NOT EXISTS (SELECT 1 FROM public.invoice_products p WHERE p.company_id = c.id AND p.name = v.name);

COMMIT;

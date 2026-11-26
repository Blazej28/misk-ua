-- Wycofanie 076: usuwa pozycje cennika FACHOWCY zaimportowane z arkusza (po nazwie), kolumny kosztów,
-- kalkulację zapisaną w ofertach i tabelę ustawień. Oferty i faktury z tymi pozycjami zostają (pozycje są w nich skopiowane).
BEGIN;
DELETE FROM public.invoice_products p
USING public.companies c
WHERE p.company_id = c.id
  AND regexp_replace(coalesce(c.nip, ''), '\D', '', 'g') = '6040226558'
  AND p.name IN (
    'Wykonanie okładzin posadzkowych na korytarzach, spocznikach klatki schodowej z płytki XXX mat. 1200 x 600mm. (Powierzchnia wycieraczek mieszkaniowych wyjęta z ilości.) wraz z gruntowaniem i fugą',
    'Wykonanie okładzin posadzkowych pod wycieraczkami mieszkaniowymi z płytki XXX mat.z odpadów wraz z gruntowaniem i fugą',
    'Wykonanie wylewki samopoziomującej wraz z pomalowaniem farbą do betonu typu pilbet w kolorze płytki pod wycieraczkami mieszkaniowymi',
    'Wykonanie okładzin biegów schodowych z płytki ryflowanej XXX .(głębokość stopnia 280mm x wysokość stopnia 170mm) wraz z fugą',
    'Wykonanie dylatacji biegów klatki schodowej oraz progu windy - silikonem pod kolor płytki XXX',
    'Wykonanie cokolików wpuszczanych (zlicowanych z płaszczyną ściany) z płytki XXX mat. na biegach klatek schodowych wraz z fugą h=8cm',
    'Wykonanie cokolików wpuszczanych z płytki XXX mat. na biegach klatek schodowych wraz z fugą',
    'Wycieraczki przed mieszkaniami 800x400mm - montaż ramki, wycieraczka typu Polentex Combi Junior grubości 12mm kolor antracyt',
    'Wycieraczki duże w wiatrołapach 1200x1200mm- montaż ramki, przygotowanie podłoża z płytek pod wycieraczkę oraz wycieraczka szczotka+podwójny ryps , kolor antracyt',
    'Wykonanie okładziny podłogowej w windach - na kleju żywicznym epoksydowym bez cokołów - płytka XXX.',
    'Silikonowanie cokolików korytarzy i biegów schodowych',
    'Wykonanie 2 warstw izolacji przeciwwodnej w płynie w pomieszczeniach technicznych',
    'Wywinięcia taśm/bandaży izolacyjnej na ściany pom. technicznych',
    'Wykonanie okładzin posadzkowych z gresu technicznego w pomieszczeniach piwnicznych',
    'Wykonanie cokolików z gresu technicznego (h=10cm) w pom. piwnicznych',
    'Ułożenie płyt gresowych gr. 2cm na podstawkach systemowych - tarasy - płytka szara XXX, wym. 60 cm x 60 cm',
    'Wykonanie okładzin progów balkonowych z płytki gresowej szarej (dokładny kolor do uzgodnienia) (głębokość stopnia 180mm x wysokość stopnia 120mm)'
  );
ALTER TABLE public.sales_offers DROP COLUMN IF EXISTS costing;
ALTER TABLE public.invoice_products DROP COLUMN IF EXISTS cost_labor;
ALTER TABLE public.invoice_products DROP COLUMN IF EXISTS cost_aux_material;
ALTER TABLE public.invoice_products DROP COLUMN IF EXISTS cost_base_material;
DROP TABLE IF EXISTS public.offer_costing_settings;
COMMIT;

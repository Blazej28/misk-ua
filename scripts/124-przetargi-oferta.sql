-- 124: Przetargi – szkic oferty przygotowany z przetargu jest przypięty do przetargu (link „Twoja oferta” na karcie przetargu).
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 124-przetargi-oferta-ROLLBACK.sql
ALTER TABLE public.public_tender_marks ADD COLUMN IF NOT EXISTS offer_id uuid REFERENCES public.sales_offers(id) ON DELETE SET NULL;

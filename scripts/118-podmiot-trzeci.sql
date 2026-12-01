-- 118: Faktury sprzedaży – podmioty trzecie (FA(3) Podmiot3): odbiorca, oddział z identyfikatorem wewnętrznym,
-- JST, członek grupy VAT, płatnik, dodatkowy nabywca. Lista obiektów JSON (zob. lib/invoicing/third-parties.ts).
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS third_parties jsonb NOT NULL DEFAULT '[]'::jsonb;

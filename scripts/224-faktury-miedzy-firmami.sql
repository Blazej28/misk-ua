-- UA 224 – Faktury między firmami w MiSK (10.12.2026): faktura sprzedaży wystawiona w aplikacji przez firmę A trafia od razu
-- do Zakupów firmy B (nabywca po NIP też używa MiSK) – wiersz ksef_imported_invoices z origin = 'misk'.
-- Dziennik misk_invoice_deliveries: faktura usunięta przez nabywcę nie wraca; tylko serwer (RLS bez polityk).

ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS misk_sales_invoice_id uuid,
  ADD COLUMN IF NOT EXISTS misk_seller_company_id text;
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_misk_sales ON public.ksef_imported_invoices (misk_sales_invoice_id) WHERE misk_sales_invoice_id IS NOT NULL;

-- Nowe źródło faktury zakupu: 'misk' (obok 'ksef' i 'photo')
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.ksef_imported_invoices'::regclass AND conname = 'ksef_imported_invoices_origin_check') THEN
    ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT ksef_imported_invoices_origin_check;
    ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_origin_check CHECK (origin = ANY (ARRAY['ksef'::text, 'photo'::text, 'misk'::text]));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.misk_invoice_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_invoice_id uuid NOT NULL,
  seller_company_id text NOT NULL,
  buyer_company_id text NOT NULL,
  purchase_id uuid,
  status text NOT NULL DEFAULT 'delivered' CHECK (status IN ('delivered', 'linked', 'removed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sales_invoice_id, buyer_company_id)
);
CREATE INDEX IF NOT EXISTS idx_misk_invoice_deliveries_buyer ON public.misk_invoice_deliveries (buyer_company_id);
ALTER TABLE public.misk_invoice_deliveries ENABLE ROW LEVEL SECURITY;

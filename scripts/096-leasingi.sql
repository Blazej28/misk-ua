-- 096: Leasingi (osobny moduł „Leasingi”) — umowy leasingu dowolnych rzeczy: auto, maszyna, drukarka, sprzęt IT…
--   leases: przedmiot (rodzaj + nazwa), opcjonalnie auto z „Pojazdy” (vehicle_id) albo środek trwały (fixed_asset_id),
--           leasingodawca, nr umowy, operacyjny/finansowy, daty, raty, opłata wstępna, wykup, wartość przedmiotu,
--           odliczenie VAT, kategoria auta i emisja CO2 (limit kosztów osobówek), plik umowy, data wykupu.
--   ksef_imported_invoices.lease_id: faktura leasingowa z KSeF przypięta do umowy.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 096-leasingi-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS public.leases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  subject_kind text NOT NULL DEFAULT 'vehicle' CHECK (subject_kind IN ('vehicle', 'machine', 'it', 'other')),
  subject_name text,
  vehicle_id uuid REFERENCES public.vehicles(id) ON DELETE SET NULL,
  fixed_asset_id uuid REFERENCES public.fixed_assets(id) ON DELETE SET NULL,
  lessor_name text NOT NULL CHECK (length(btrim(lessor_name)) > 0),
  lessor_nip text,
  contract_number text,
  lease_type text NOT NULL DEFAULT 'operating' CHECK (lease_type IN ('operating', 'financial')),
  start_date date,
  end_date date,
  installments_count int CHECK (installments_count IS NULL OR installments_count BETWEEN 1 AND 240),
  installment_net numeric(12,2),
  initial_payment_net numeric(12,2),
  buyout_net numeric(12,2),
  subject_value_net numeric(12,2),
  currency text NOT NULL DEFAULT 'PLN',
  vat_deduction text NOT NULL DEFAULT '100' CHECK (vat_deduction IN ('100', '50')),
  car_category text CHECK (car_category IS NULL OR car_category IN ('passenger', 'truck')),
  emission text CHECK (emission IS NULL OR emission IN ('electric', 'low', 'other')),
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  bought_out_at date,
  notes text,
  end_reminder_sent_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_leases_company ON public.leases(company_id);
CREATE INDEX IF NOT EXISTS idx_leases_vehicle ON public.leases(vehicle_id) WHERE vehicle_id IS NOT NULL;
ALTER TABLE public.leases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.leases FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on leases" ON public.leases;
CREATE POLICY "Service role full access on leases" ON public.leases FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS lease_id uuid REFERENCES public.leases(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_ksef_imported_lease ON public.ksef_imported_invoices(lease_id) WHERE lease_id IS NOT NULL;

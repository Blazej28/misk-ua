-- 096: Leasingi aut (moduł Pojazdy) — umowa leasingu przypięta do auta.
--   vehicle_leases: leasingodawca, nr umowy, rodzaj (operacyjny/finansowy), daty, raty, opłata wstępna, wykup,
--                   wartość auta, odliczenie VAT, kategoria auta i emisja CO2 (do limitu kosztów), plik umowy, wykup.
--   ksef_imported_invoices.vehicle_lease_id: faktura leasingowa z KSeF przypięta do umowy.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 096-leasingi-aut-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.vehicle_leases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  vehicle_id uuid NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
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
  vehicle_value_net numeric(12,2),
  currency text NOT NULL DEFAULT 'PLN',
  vat_deduction text NOT NULL DEFAULT '50' CHECK (vat_deduction IN ('100', '50')),
  car_category text NOT NULL DEFAULT 'passenger' CHECK (car_category IN ('passenger', 'truck')),
  emission text NOT NULL DEFAULT 'other' CHECK (emission IN ('electric', 'low', 'other')),
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  bought_out_at date,
  notes text,
  end_reminder_sent_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_leases_vehicle ON public.vehicle_leases(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_leases_company ON public.vehicle_leases(company_id);
ALTER TABLE public.vehicle_leases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vehicle_leases FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on vehicle_leases" ON public.vehicle_leases;
CREATE POLICY "Service role full access on vehicle_leases" ON public.vehicle_leases FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS vehicle_lease_id uuid REFERENCES public.vehicle_leases(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_ksef_imported_vehicle_lease ON public.ksef_imported_invoices(vehicle_lease_id) WHERE vehicle_lease_id IS NOT NULL;

COMMIT;

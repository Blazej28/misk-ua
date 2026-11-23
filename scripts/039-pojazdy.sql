-- 039: Pojazdy firmy (kartoteka aut, tankowania i serwisy, przypisywanie kosztów do auta)
--   vehicles: auta firmy (rejestracja, marka, przebieg startowy, przegląd, interwał oleju, znaczniki przypomnień)
--   vehicle_events: tankowania, wymiany oleju, przeglądy, serwisy, opony (przebieg, litry, kwota, zdjęcia, powiązana faktura)
--   vehicle_id na fakturach z KSeF, dokumentach i polisach (koszt przypisany do auta)
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 039-pojazdy-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  registration text NOT NULL CHECK (length(btrim(registration)) > 0),
  make text,
  model text,
  production_year int,
  vin text,
  fuel_type text NOT NULL DEFAULT 'diesel' CHECK (fuel_type IN ('diesel', 'petrol', 'lpg', 'hybrid', 'electric', 'other')),
  initial_odometer int NOT NULL DEFAULT 0 CHECK (initial_odometer >= 0),
  inspection_due_date date,
  oil_interval_km int NOT NULL DEFAULT 15000 CHECK (oil_interval_km > 0),
  oil_interval_months int NOT NULL DEFAULT 12 CHECK (oil_interval_months > 0),
  last_oil_change_km int,
  last_oil_change_date date,
  driver_name text,
  notes text,
  reminders_enabled boolean NOT NULL DEFAULT true,
  inspection_reminder_month_sent_at timestamptz,
  inspection_reminder_week_sent_at timestamptz,
  oil_reminder_sent_at timestamptz,
  archived_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vehicles_registration ON public.vehicles(company_id, upper(regexp_replace(registration, '[^A-Za-z0-9]', '', 'g')));
CREATE INDEX IF NOT EXISTS idx_vehicles_company ON public.vehicles(company_id);
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vehicles FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on vehicles" ON public.vehicles;
CREATE POLICY "Service role full access on vehicles" ON public.vehicles FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.vehicle_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  vehicle_id uuid REFERENCES public.vehicles(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'fuel' CHECK (kind IN ('fuel', 'oil', 'inspection', 'service', 'tires', 'other')),
  status text NOT NULL DEFAULT 'done' CHECK (status IN ('draft', 'done')),
  event_date date NOT NULL DEFAULT CURRENT_DATE,
  odometer int CHECK (odometer IS NULL OR odometer >= 0),
  liters numeric(10,2) CHECK (liters IS NULL OR liters >= 0),
  amount numeric(12,2),
  currency text NOT NULL DEFAULT 'PLN',
  full_tank boolean NOT NULL DEFAULT true,
  station text,
  seller_nip text,
  invoice_number text,
  notes text,
  odometer_photo_url text,
  receipt_url text,
  receipt_name text,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  ksef_invoice_id uuid REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'upload', 'whatsapp')),
  whatsapp_phone text,
  ai_note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_events_vehicle ON public.vehicle_events(vehicle_id, event_date);
CREATE INDEX IF NOT EXISTS idx_vehicle_events_company ON public.vehicle_events(company_id, created_at);
CREATE INDEX IF NOT EXISTS idx_vehicle_events_draft ON public.vehicle_events(company_id, whatsapp_phone, created_at) WHERE status = 'draft';
ALTER TABLE public.vehicle_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vehicle_events FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on vehicle_events" ON public.vehicle_events;
CREATE POLICY "Service role full access on vehicle_events" ON public.vehicle_events FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS vehicle_id uuid REFERENCES public.vehicles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_ksef_imported_vehicle ON public.ksef_imported_invoices(vehicle_id) WHERE vehicle_id IS NOT NULL;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS vehicle_id uuid REFERENCES public.vehicles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_documents_vehicle ON public.documents(vehicle_id) WHERE vehicle_id IS NOT NULL;
ALTER TABLE public.insurance_policies ADD COLUMN IF NOT EXISTS vehicle_id uuid REFERENCES public.vehicles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_insurance_policies_vehicle ON public.insurance_policies(vehicle_id) WHERE vehicle_id IS NOT NULL;

COMMIT;

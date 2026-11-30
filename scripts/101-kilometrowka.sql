-- 101: Kilometrówka w Pojazdach
--   vehicles.usage_kind: company (auto firmowe, ewidencja przebiegu VAT) | private (prywatne auto w firmie, zwrot po stawkach za km)
--   vehicles.rate_class: klasa stawki z rozporządzenia (car_le900 | car_gt900 | motorcycle | moped), vehicles.rate_per_km: własna stawka (niższa od ustawowej)
--   vehicles.vat26_date: data złożenia VAT-26 (auto z odliczeniem 100% VAT)
--   vehicle_trips: przejazdy (data, trasa skąd–dokąd, cel, km, kierowca, stawka)
--   vehicle_mileage_months: stan licznika na początek i koniec miesiąca
--   vehicle_routes: stałe trasy firmy do szybkiego wpisu
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 101-kilometrowka-ROLLBACK.sql
ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS usage_kind text NOT NULL DEFAULT 'company' CHECK (usage_kind IN ('company', 'private')),
  ADD COLUMN IF NOT EXISTS rate_class text NOT NULL DEFAULT 'car_gt900' CHECK (rate_class IN ('car_le900', 'car_gt900', 'motorcycle', 'moped')),
  ADD COLUMN IF NOT EXISTS rate_per_km numeric(6,4) CHECK (rate_per_km IS NULL OR rate_per_km >= 0),
  ADD COLUMN IF NOT EXISTS vat26_date date;

CREATE TABLE IF NOT EXISTS public.vehicle_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  vehicle_id uuid NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  trip_date date NOT NULL DEFAULT CURRENT_DATE,
  route_from text NOT NULL,
  route_to text NOT NULL,
  purpose text NOT NULL,
  distance_km numeric(8,1) NOT NULL CHECK (distance_km > 0),
  driver_name text,
  odometer_start int CHECK (odometer_start IS NULL OR odometer_start >= 0),
  odometer_end int CHECK (odometer_end IS NULL OR odometer_end >= 0),
  rate_per_km numeric(6,4),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'whatsapp')),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_trips_vehicle ON public.vehicle_trips(vehicle_id, trip_date, created_at);
CREATE INDEX IF NOT EXISTS idx_vehicle_trips_company ON public.vehicle_trips(company_id);
ALTER TABLE public.vehicle_trips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vehicle_trips FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on vehicle_trips" ON public.vehicle_trips;
CREATE POLICY "Service role full access on vehicle_trips" ON public.vehicle_trips FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.vehicle_mileage_months (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  vehicle_id uuid NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  month text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  odometer_start int CHECK (odometer_start IS NULL OR odometer_start >= 0),
  odometer_end int CHECK (odometer_end IS NULL OR odometer_end >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vehicle_id, month)
);
ALTER TABLE public.vehicle_mileage_months ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vehicle_mileage_months FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on vehicle_mileage_months" ON public.vehicle_mileage_months;
CREATE POLICY "Service role full access on vehicle_mileage_months" ON public.vehicle_mileage_months FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.vehicle_routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  route_from text NOT NULL,
  route_to text NOT NULL,
  purpose text,
  distance_km numeric(8,1) NOT NULL CHECK (distance_km > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_routes_company ON public.vehicle_routes(company_id);
ALTER TABLE public.vehicle_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vehicle_routes FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on vehicle_routes" ON public.vehicle_routes;
CREATE POLICY "Service role full access on vehicle_routes" ON public.vehicle_routes FOR ALL TO service_role USING (true) WITH CHECK (true);

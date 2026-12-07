-- 177: Модуль „Зберігання шин” (port PL 183) – (warsztaty, serwisy oponiarskie, hotele opon)
--   tire_settings      – ustawienia firmy: cena za sezon, VAT, okres przechowywania, terminy przypomnień,
--                        minimalny bieżnik, godziny rezerwacji, numeracja kompletów
--   tire_customers     – kartoteka klientów przechowalni (osoba albo firma, telefon, e-mail, indywidualna cena,
--                        losowy token linku dla klienta do rezerwacji terminu)
--   tire_vehicles      – pojazdy klientów i numery rejestracyjne
--   tire_locations     – miejsca w magazynie: sektor, regał, półka (pojemność w kompletach)
--   tire_sets          – komplety opon / kół: sezon, producent, model, rozmiar, DOT, bieżnik, stan, felgi, TPMS
--   tire_stays         – sezony przechowywania (przyjęcie → wydanie, kto przyjął i wydał, bieżnik przy przyjęciu i wydaniu)
--   tire_set_photos    – zdjęcia kompletów (pliki w prywatnym magazynie „tire-photos”, dostęp tylko przez serwer)
--   tire_events        – historia kompletu: przyjęcia, wydania, przeniesienia, zmiany stanu, usługi, wiadomości
--   tire_charges       – opłaty za przechowywanie i usługi, płatności, powiązanie z fakturą sprzedaży
--   tire_appointments  – kalendarz wymian (także prośby klientów z linku rezerwacji)
--   tire_messages      – wiadomości do klientów (e-mail, SMS, WhatsApp) z ochroną przed dublami
--   Moduł włączany na życzenie: dopisujemy 'tire_storage' do wyłączonych modułów nowych i obecnych firm.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 177-przechowalnia-opon-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.tire_settings (
  company_id text PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  price_season numeric(12,2) NOT NULL DEFAULT 0,
  vat_rate text NOT NULL DEFAULT '20',
  storage_months integer NOT NULL DEFAULT 6 CHECK (storage_months BETWEEN 1 AND 24),
  spring_reminder text NOT NULL DEFAULT '03-15',
  autumn_reminder text NOT NULL DEFAULT '10-15',
  min_tread_summer numeric(4,1) NOT NULL DEFAULT 3.0,
  min_tread_winter numeric(4,1) NOT NULL DEFAULT 4.0,
  storage_end_days integer NOT NULL DEFAULT 14,
  booking_enabled boolean NOT NULL DEFAULT true,
  booking_hours jsonb NOT NULL DEFAULT '{"from":"08:00","to":"17:00","days":[1,2,3,4,5],"slot":30}'::jsonb,
  auto_email boolean NOT NULL DEFAULT true,
  auto_sms boolean NOT NULL DEFAULT false,
  number_prefix text NOT NULL DEFAULT 'КШ',
  next_number integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tire_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'person' CHECK (kind IN ('person','company')),
  name text NOT NULL,
  tax_id text,
  phone text,
  email text,
  address text,
  postal_code text,
  city text,
  contractor_id uuid,
  price_season numeric(12,2),
  preferred_channel text NOT NULL DEFAULT 'sms' CHECK (preferred_channel IN ('sms','email','whatsapp')),
  consent_reminders boolean NOT NULL DEFAULT true,
  booking_token text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  notes text,
  archived boolean NOT NULL DEFAULT false,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_customers_company_idx ON public.tire_customers (company_id, name);
CREATE UNIQUE INDEX IF NOT EXISTS tire_customers_token_idx ON public.tire_customers (booking_token);

CREATE TABLE IF NOT EXISTS public.tire_vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.tire_customers(id) ON DELETE CASCADE,
  plate text NOT NULL,
  make text,
  model text,
  vin text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_vehicles_customer_idx ON public.tire_vehicles (customer_id);
CREATE INDEX IF NOT EXISTS tire_vehicles_plate_idx ON public.tire_vehicles (company_id, plate);

CREATE TABLE IF NOT EXISTS public.tire_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  sector text NOT NULL,
  rack text NOT NULL DEFAULT '',
  shelf text NOT NULL DEFAULT '',
  capacity integer NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 100),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tire_locations_place_idx ON public.tire_locations (company_id, sector, rack, shelf);

CREATE TABLE IF NOT EXISTS public.tire_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  number text NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.tire_customers(id) ON DELETE RESTRICT,
  vehicle_id uuid REFERENCES public.tire_vehicles(id) ON DELETE SET NULL,
  season text NOT NULL DEFAULT 'winter' CHECK (season IN ('summer','winter','all_season')),
  with_rims boolean NOT NULL DEFAULT false,
  quantity integer NOT NULL DEFAULT 4 CHECK (quantity BETWEEN 1 AND 12),
  brand text,
  model text,
  size text,
  dot text,
  tread_mm jsonb NOT NULL DEFAULT '[]'::jsonb,
  condition text NOT NULL DEFAULT 'good' CHECK (condition IN ('new','good','fair','worn','damaged')),
  damages text,
  rims text NOT NULL DEFAULT 'none' CHECK (rims IN ('none','steel','alloy')),
  rims_info text,
  tpms boolean NOT NULL DEFAULT false,
  tpms_info text,
  status text NOT NULL DEFAULT 'stored' CHECK (status IN ('stored','released','disposed')),
  location_id uuid REFERENCES public.tire_locations(id) ON DELETE SET NULL,
  stored_at timestamptz,
  storage_until date,
  price_season numeric(12,2),
  needs_replacement boolean NOT NULL DEFAULT false,
  replacement_notified_at timestamptz,
  end_notified_for date,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tire_sets_number_idx ON public.tire_sets (company_id, number);
CREATE INDEX IF NOT EXISTS tire_sets_customer_idx ON public.tire_sets (customer_id);
CREATE INDEX IF NOT EXISTS tire_sets_status_idx ON public.tire_sets (company_id, status);

CREATE TABLE IF NOT EXISTS public.tire_stays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  set_id uuid NOT NULL REFERENCES public.tire_sets(id) ON DELETE CASCADE,
  season_label text,
  received_at timestamptz NOT NULL DEFAULT now(),
  received_by text,
  received_by_name text,
  released_at timestamptz,
  released_by text,
  released_by_name text,
  location_id uuid REFERENCES public.tire_locations(id) ON DELETE SET NULL,
  tread_in jsonb NOT NULL DEFAULT '[]'::jsonb,
  tread_out jsonb,
  condition_in text,
  condition_out text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_stays_set_idx ON public.tire_stays (set_id, received_at DESC);

CREATE TABLE IF NOT EXISTS public.tire_set_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  set_id uuid NOT NULL REFERENCES public.tire_sets(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  mime_type text NOT NULL DEFAULT 'image/jpeg',
  bytes integer NOT NULL DEFAULT 0,
  caption text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_set_photos_set_idx ON public.tire_set_photos (set_id, created_at);

CREATE TABLE IF NOT EXISTS public.tire_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  set_id uuid REFERENCES public.tire_sets(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.tire_customers(id) ON DELETE CASCADE,
  kind text NOT NULL,
  label text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  user_id text,
  user_name text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_events_set_idx ON public.tire_events (set_id, at DESC);
CREATE INDEX IF NOT EXISTS tire_events_customer_idx ON public.tire_events (customer_id, at DESC);

CREATE TABLE IF NOT EXISTS public.tire_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.tire_customers(id) ON DELETE CASCADE,
  set_id uuid REFERENCES public.tire_sets(id) ON DELETE SET NULL,
  stay_id uuid REFERENCES public.tire_stays(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'storage' CHECK (kind IN ('storage','service','other')),
  description text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  vat_rate text NOT NULL DEFAULT '20',
  due_date date,
  status text NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','paid','cancelled')),
  paid_at timestamptz,
  payment_method text,
  invoice_id uuid REFERENCES public.sales_invoices(id) ON DELETE SET NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_charges_company_idx ON public.tire_charges (company_id, status, due_date);
CREATE INDEX IF NOT EXISTS tire_charges_customer_idx ON public.tire_charges (customer_id);

CREATE TABLE IF NOT EXISTS public.tire_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.tire_customers(id) ON DELETE CASCADE,
  set_id uuid REFERENCES public.tire_sets(id) ON DELETE SET NULL,
  plate text,
  contact_name text,
  contact_phone text,
  starts_at timestamptz NOT NULL,
  duration_min integer NOT NULL DEFAULT 30 CHECK (duration_min BETWEEN 5 AND 480),
  kind text NOT NULL DEFAULT 'swap' CHECK (kind IN ('swap','storage','release','other')),
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('requested','confirmed','done','cancelled')),
  source text NOT NULL DEFAULT 'app' CHECK (source IN ('app','client')),
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_appointments_company_idx ON public.tire_appointments (company_id, starts_at);

CREATE TABLE IF NOT EXISTS public.tire_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.tire_customers(id) ON DELETE CASCADE,
  set_id uuid REFERENCES public.tire_sets(id) ON DELETE SET NULL,
  kind text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email','sms','whatsapp')),
  dedupe_key text,
  to_address text,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
  error text,
  sent_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tire_messages_dedupe_idx ON public.tire_messages (company_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS tire_messages_pending_idx ON public.tire_messages (company_id, status, created_at DESC);

-- Dostęp wyłącznie przez serwer aplikacji (service_role); przeglądarka nie czyta tych tabel bezpośrednio
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tire_settings','tire_customers','tire_vehicles','tire_locations','tire_sets','tire_stays','tire_set_photos','tire_events','tire_charges','tire_appointments','tire_messages'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "Service role full access on %s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "Service role full access on %s" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

-- Moduł włączany na życzenie: nowe firmy mają go wyłączonego, obecne też (włącza właściciel albo onboarding)
DO $$
DECLARE d text;
BEGIN
  SELECT column_default INTO d FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'disabled_modules';
  IF d IS NOT NULL AND position('tire_storage' in d) = 0 THEN
    EXECUTE format('ALTER TABLE public.companies ALTER COLUMN disabled_modules SET DEFAULT array_append(%s, %L)', d, 'tire_storage');
  END IF;
END $$;
UPDATE public.companies
   SET disabled_modules = array_append(coalesce(disabled_modules, '{}'::text[]), 'tire_storage')
 WHERE NOT ('tire_storage' = ANY (coalesce(disabled_modules, '{}'::text[])));

COMMIT;

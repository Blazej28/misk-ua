-- UA 211: Moduł „Wizyty i rezerwacje” (Візити та бронювання) (myjnie, warsztaty, salony, fryzjerzy, serwisy)
--   booking_settings     – godziny otwarcia, krok siatki, ile terminów proponować, przypomnienia, stanowisko przechowalni opon
--   booking_resources    – pracownicy, stanowiska i urządzenia (każde ma własny kalendarz, opcjonalnie własne godziny)
--   booking_services     – usługi z czasem trwania, przerwą po usłudze i zasobami, które mogą ją wykonać
--   booking_appointments – wizyty; ZAKAZ NAKŁADANIA SIĘ wizyt na tym samym zasobie pilnuje sama baza (EXCLUDE)
--   booking_offers       – propozycje terminów wysłane klientowi (SMS/WhatsApp/e-mail) i jego odpowiedzi
--   booking_waitlist     – klienci zainteresowani wcześniejszym terminem (informacja o zwolnionym terminie)
--   booking_messages     – dziennik wiadomości modułu z ochroną przed dublami przypomnień
--   Moduł włączany na życzenie: dopisujemy 'bookings' do wyłączonych modułów nowych i obecnych firm.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 211-wizyty-rezerwacje-ROLLBACK.sql
BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.booking_settings (
  company_id text PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  hours jsonb NOT NULL DEFAULT '{"from":"08:00","to":"17:00","days":[1,2,3,4,5]}',
  step_min integer NOT NULL DEFAULT 15 CHECK (step_min BETWEEN 5 AND 120),
  lead_min integer NOT NULL DEFAULT 60 CHECK (lead_min BETWEEN 0 AND 10080),
  horizon_days integer NOT NULL DEFAULT 21 CHECK (horizon_days BETWEEN 1 AND 180),
  offer_count integer NOT NULL DEFAULT 2 CHECK (offer_count BETWEEN 1 AND 5),
  offer_valid_hours integer NOT NULL DEFAULT 48 CHECK (offer_valid_hours BETWEEN 1 AND 336),
  reminder_hours integer[] NOT NULL DEFAULT '{24}',
  cancel_until_hours integer NOT NULL DEFAULT 2 CHECK (cancel_until_hours BETWEEN 0 AND 168),
  ai_replies boolean NOT NULL DEFAULT true,
  tire_resource_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.booking_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'employee' CHECK (kind IN ('employee','station','device')),
  name text NOT NULL,
  employee_id text,
  hours jsonb,
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_resources_company_idx ON public.booking_resources (company_id, sort);

CREATE TABLE IF NOT EXISTS public.booking_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  duration_min integer NOT NULL DEFAULT 30 CHECK (duration_min BETWEEN 5 AND 720),
  buffer_min integer NOT NULL DEFAULT 0 CHECK (buffer_min BETWEEN 0 AND 240),
  price numeric(12,2),
  resource_ids uuid[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_services_company_idx ON public.booking_services (company_id, sort);

CREATE TABLE IF NOT EXISTS public.booking_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  service_id uuid REFERENCES public.booking_services(id) ON DELETE SET NULL,
  service_name text,
  resource_id uuid REFERENCES public.booking_resources(id) ON DELETE SET NULL,
  contractor_key text,
  customer_name text,
  customer_phone text,
  customer_email text,
  channel text CHECK (channel IN ('sms','whatsapp','email')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  block_until timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','done','cancelled','no_show')),
  source text NOT NULL DEFAULT 'app' CHECK (source IN ('app','link','sms','whatsapp','email','waitlist')),
  offer_id uuid,
  token text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  notes text,
  cancel_reason text,
  cancelled_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at AND block_until >= ends_at)
);
CREATE INDEX IF NOT EXISTS booking_appointments_company_idx ON public.booking_appointments (company_id, starts_at);
CREATE INDEX IF NOT EXISTS booking_appointments_phone_idx ON public.booking_appointments (company_id, customer_phone);
CREATE INDEX IF NOT EXISTS booking_appointments_contractor_idx ON public.booking_appointments (company_id, contractor_key);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_no_double_resource') THEN
    ALTER TABLE public.booking_appointments ADD CONSTRAINT booking_no_double_resource
      EXCLUDE USING gist (resource_id WITH =, tstzrange(starts_at, block_until, '[)') WITH &&)
      WHERE (status = 'confirmed' AND resource_id IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_no_double_company') THEN
    ALTER TABLE public.booking_appointments ADD CONSTRAINT booking_no_double_company
      EXCLUDE USING gist (company_id WITH =, tstzrange(starts_at, block_until, '[)') WITH &&)
      WHERE (status = 'confirmed' AND resource_id IS NULL);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.booking_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  contractor_key text,
  customer_name text,
  customer_phone text,
  customer_email text,
  channel text CHECK (channel IN ('sms','whatsapp','email')),
  service_id uuid REFERENCES public.booking_services(id) ON DELETE SET NULL,
  resource_id uuid REFERENCES public.booking_resources(id) ON DELETE SET NULL,
  slots jsonb NOT NULL DEFAULT '[]',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','declined','expired','cancelled')),
  appointment_id uuid REFERENCES public.booking_appointments(id) ON DELETE SET NULL,
  reschedule_of uuid REFERENCES public.booking_appointments(id) ON DELETE SET NULL,
  waitlist_id uuid,
  last_reply text,
  clarify_count integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_offers_open_idx ON public.booking_offers (company_id, customer_phone, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.booking_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  contractor_key text,
  customer_name text NOT NULL,
  customer_phone text,
  customer_email text,
  channel text CHECK (channel IN ('sms','whatsapp','email')),
  service_id uuid REFERENCES public.booking_services(id) ON DELETE SET NULL,
  resource_id uuid REFERENCES public.booking_resources(id) ON DELETE SET NULL,
  date_from date NOT NULL,
  date_to date NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','offered','booked','removed')),
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_waitlist_company_idx ON public.booking_waitlist (company_id, status, date_from);

CREATE TABLE IF NOT EXISTS public.booking_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  appointment_id uuid REFERENCES public.booking_appointments(id) ON DELETE CASCADE,
  offer_id uuid REFERENCES public.booking_offers(id) ON DELETE CASCADE,
  direction text NOT NULL DEFAULT 'out' CHECK (direction IN ('out','in')),
  kind text NOT NULL,
  channel text,
  to_address text,
  body text NOT NULL,
  status text NOT NULL CHECK (status IN ('sent','manual','failed','received','duplicate')),
  open_url text,
  dedupe_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS booking_messages_dedupe_idx ON public.booking_messages (company_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS booking_messages_company_idx ON public.booking_messages (company_id, created_at DESC);

-- Dostęp wyłącznie przez serwer aplikacji (service_role)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['booking_settings','booking_resources','booking_services','booking_appointments','booking_offers','booking_waitlist','booking_messages'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "Service role full access on %s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "Service role full access on %s" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

-- Moduł włączany na życzenie
DO $$
DECLARE d text;
BEGIN
  SELECT column_default INTO d FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'disabled_modules';
  IF d IS NOT NULL AND position('bookings' in d) = 0 THEN
    EXECUTE format('ALTER TABLE public.companies ALTER COLUMN disabled_modules SET DEFAULT array_append(%s, %L)', d, 'bookings');
  END IF;
END $$;
UPDATE public.companies
   SET disabled_modules = array_append(coalesce(disabled_modules, '{}'::text[]), 'bookings')
 WHERE NOT ('bookings' = ANY (coalesce(disabled_modules, '{}'::text[])));

COMMIT;

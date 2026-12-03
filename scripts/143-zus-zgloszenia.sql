-- 143: Zgłoszenia ZUA / ZWUA w „ZUS klientów”: oddział NFZ klienta i ślad pobranych zgłoszeń (żeby nie zgłaszać dwa razy).
-- Tylko serwer (service role): RLS bez polityk, jak w 140.
ALTER TABLE public.zus_client_settings ADD COLUMN IF NOT EXISTS nfz_code text CHECK (nfz_code IS NULL OR nfz_code ~ '^(0[1-9]|1[0-6])R$');
CREATE TABLE IF NOT EXISTS public.zus_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  person_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('zua', 'zwua')),
  event_date date NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  generated_by uuid,
  UNIQUE (company_id, person_key, kind, event_date)
);
ALTER TABLE public.zus_registrations ENABLE ROW LEVEL SECURITY;

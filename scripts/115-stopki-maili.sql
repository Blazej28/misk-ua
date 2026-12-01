-- 115: Stopki maili pracowników (Ustawienia → „Adres e-mail firmy” → „Stopki maili pracowników”).
-- Każda osoba w firmie ma własną stopkę dodawaną do odpowiedzi wysyłanych z adresu firmy („Odpowiedz” przy mailu).
-- logo_data NULL = logo firmy z Ustawień faktur. logo_token = losowy klucz publicznego adresu obrazka w mailu.
CREATE TABLE IF NOT EXISTS public.email_signatures (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  full_name text,
  phone text,
  company_lines text,
  logo_data text,
  show_logo boolean NOT NULL DEFAULT true,
  theme text NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
  logo_token uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_signatures_logo_token ON public.email_signatures(logo_token);
ALTER TABLE public.email_signatures ENABLE ROW LEVEL SECURITY;

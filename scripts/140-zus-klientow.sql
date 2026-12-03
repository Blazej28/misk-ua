-- 140: ZUS klientów (Panel biura → „ZUS klientów”): pełnomocnictwo PEL, deklaracja wysłana do ZUS
-- i saldo ze „stanu rozliczeń” z eZUS (wgrany wydruk odczytany przez AI albo wpis ręczny).
-- ZUS nie udostępnia programom stanu konta płatnika, dlatego saldo jest odczytem z dnia „as_of”.
-- Tylko serwer (service role): RLS włączone, bez polityk.

CREATE TABLE IF NOT EXISTS public.zus_client_settings (
  company_id text PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  pel_status text CHECK (pel_status IS NULL OR pel_status IN ('yes', 'no', 'pending')),
  pel_person text,
  pel_date date,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.zus_client_settings ENABLE ROW LEVEL SECURITY;

-- Deklaracja rozliczeniowa (DRA z RCA/RSA) za miesiąc oznaczona jako wysłana do ZUS
CREATE TABLE IF NOT EXISTS public.zus_months (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  month text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  declared_at timestamptz NOT NULL DEFAULT now(),
  declared_by text,
  PRIMARY KEY (company_id, month)
);
ALTER TABLE public.zus_months ENABLE ROW LEVEL SECURITY;

-- Odczyty salda płatnika w ZUS (historia; na ekranie najnowszy)
CREATE TABLE IF NOT EXISTS public.zus_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  as_of date NOT NULL,
  arrears numeric(14,2) NOT NULL DEFAULT 0 CHECK (arrears >= 0),
  overpayment numeric(14,2) NOT NULL DEFAULT 0 CHECK (overpayment >= 0),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'file')),
  file_name text,
  note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS zus_balances_company_idx ON public.zus_balances (company_id, as_of DESC, created_at DESC);
ALTER TABLE public.zus_balances ENABLE ROW LEVEL SECURITY;

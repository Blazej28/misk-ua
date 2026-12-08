-- 205 (UA): Program polecający (link polecający, prowizje 7% / 1%, odliczanie od faktury za MiSK).
--   referral_codes        – link polecający każdej osoby (kod), firma, której fakturę pomniejszają prowizje,
--                           indywidualne stawki ustawione przez superadmina, blokada.
--   referrals             – kto kogo polecił (na stałe): polecający (poziom 1), jego polecający (poziom 2),
--                           polecona osoba i firma, typ (firma / biuro rachunkowe), rabat dla poleconego, blokada nadużyć.
--   referral_commissions  – prowizja od opłaconej faktury abonamentowej poleconej firmy (poziom 1 albo 2),
--                           liczona od pełnej kwoty netto (przed jej własnymi odliczeniami).
--   referral_invoice_lines – odliczenia na fakturach MiSK: rabat poleconego i prowizje polecającego (saldo).
-- Ustawienia (procenty, rabat, data startu) w system_settings, klucz 'referral_program' (JSON).
-- Tylko CREATE ... IF NOT EXISTS – nic nie jest kasowane. Można uruchomić wielokrotnie.
-- Wycofanie: 205-program-polecajacy-ROLLBACK.sql
DO $$
DECLARE user_type text; company_type text; invoice_type text;
BEGIN
  SELECT data_type INTO user_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';
  SELECT data_type INTO company_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'id';
  SELECT data_type INTO invoice_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'sales_invoices' AND column_name = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.referral_codes (
      user_id %1$s PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
      code text NOT NULL UNIQUE,
      credit_company_id %2$s REFERENCES public.companies(id) ON DELETE SET NULL,
      l1_pct numeric(5,2),
      l2_pct numeric(5,2),
      blocked boolean NOT NULL DEFAULT false,
      note text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  $f$, user_type, company_type);

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.referrals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code text NOT NULL,
      referrer_user_id %1$s NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      level2_user_id %1$s REFERENCES public.users(id) ON DELETE SET NULL,
      referred_user_id %1$s NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
      referred_company_id %2$s REFERENCES public.companies(id) ON DELETE SET NULL,
      referred_nip text,
      referred_kind text NOT NULL DEFAULT 'company',
      discount_pct numeric(5,2) NOT NULL DEFAULT 0,
      status text NOT NULL DEFAULT 'active',
      block_reason text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT referrals_kind_check CHECK (referred_kind IN ('company','office')),
      CONSTRAINT referrals_status_check CHECK (status IN ('active','blocked'))
    )
  $f$, user_type, company_type);

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.referral_commissions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      referral_id uuid NOT NULL REFERENCES public.referrals(id) ON DELETE CASCADE,
      beneficiary_user_id %1$s NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      level smallint NOT NULL,
      source_invoice_id %2$s NOT NULL REFERENCES public.sales_invoices(id) ON DELETE CASCADE,
      source_month text NOT NULL,
      base_net numeric(14,2) NOT NULL,
      pct numeric(5,2) NOT NULL,
      amount numeric(14,2) NOT NULL,
      currency text NOT NULL DEFAULT 'UAH',
      status text NOT NULL DEFAULT 'accrued',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT referral_commissions_level_check CHECK (level IN (1,2)),
      CONSTRAINT referral_commissions_status_check CHECK (status IN ('accrued','reversed')),
      CONSTRAINT referral_commissions_unique UNIQUE (source_invoice_id, level)
    )
  $f$, user_type, invoice_type);

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.referral_invoice_lines (
      invoice_id %2$s NOT NULL REFERENCES public.sales_invoices(id) ON DELETE CASCADE,
      kind text NOT NULL,
      user_id %1$s REFERENCES public.users(id) ON DELETE SET NULL,
      amount_net numeric(14,2) NOT NULL,
      currency text NOT NULL DEFAULT 'UAH',
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (invoice_id, kind),
      CONSTRAINT referral_invoice_lines_kind_check CHECK (kind IN ('discount','credit'))
    )
  $f$, user_type, invoice_type);
END $$;

CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON public.referrals (referrer_user_id);
CREATE INDEX IF NOT EXISTS idx_referrals_level2 ON public.referrals (level2_user_id) WHERE level2_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referrals_company ON public.referrals (referred_company_id);
CREATE INDEX IF NOT EXISTS idx_referrals_nip ON public.referrals (referred_nip) WHERE referred_nip IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referral_commissions_beneficiary ON public.referral_commissions (beneficiary_user_id, status);
CREATE INDEX IF NOT EXISTS idx_referral_commissions_referral ON public.referral_commissions (referral_id);
CREATE INDEX IF NOT EXISTS idx_referral_invoice_lines_user ON public.referral_invoice_lines (user_id) WHERE user_id IS NOT NULL;

-- Dostęp tylko z serwera (klucz service role); przeglądarka nie czyta tych tabel bezpośrednio.
ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_invoice_lines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_codes, public.referrals, public.referral_commissions, public.referral_invoice_lines FROM anon, authenticated;

INSERT INTO public.system_settings (key, value, description)
VALUES ('referral_program', '{"enabled":true,"l1Pct":7,"l2Pct":1,"discountPct":0,"startDate":"2026-12-01"}',
        'Program polecający: prowizja poziom 1 i 2 (%), rabat dla poleconej firmy (%, wyłączony – 0), od kiedy liczymy faktury')
ON CONFLICT (key) DO NOTHING;

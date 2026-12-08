-- UA 206 (PL 223): Program polecający – polecanie jako osoba albo jako firma, trzeci poziom prowizji.
--   Każda osoba ma link prywatny (company_id puste), a każda firma swój link (company_id) – używa go
--   Właściciel albo Administrator firmy. Prowizja należy do linku (osoby albo firmy): link firmy pomniejsza
--   fakturę MiSK tej firmy, link prywatny zbiera saldo osoby.
--   referrals: polecający i poziom 2 jako link (referrer_code_id, level2_code_id); polecona firma unikalna;
--     polecenie przypisane ręcznie przez superadmina (source = 'admin').
--   referral_commissions / referral_invoice_lines: komu się należy = link (beneficiary_code_id / code_id).
-- Tylko ADD COLUMN / indeksy / zdjęcie NOT NULL – nic nie jest kasowane. Można uruchomić wielokrotnie.
-- Wycofanie: 206-polecanie-jako-firma-ROLLBACK.sql
DO $$
DECLARE company_type text;
BEGIN
  SELECT data_type INTO company_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'id';
  ALTER TABLE public.referral_codes ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid();
  EXECUTE format('ALTER TABLE public.referral_codes ADD COLUMN IF NOT EXISTS company_id %s REFERENCES public.companies(id) ON DELETE CASCADE', company_type);
  IF EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
             WHERE c.conname = 'referral_codes_pkey' AND a.attname = 'user_id') THEN
    ALTER TABLE public.referral_codes DROP CONSTRAINT referral_codes_pkey;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'referral_codes_pkey') THEN
    ALTER TABLE public.referral_codes ADD CONSTRAINT referral_codes_pkey PRIMARY KEY (id);
  END IF;
  -- Link firmy nie należy do osoby (zostaje, gdy osoba odejdzie z firmy)
  ALTER TABLE public.referral_codes ALTER COLUMN user_id DROP NOT NULL;

  ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS referrer_code_id uuid REFERENCES public.referral_codes(id) ON DELETE SET NULL;
  ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS level2_code_id uuid REFERENCES public.referral_codes(id) ON DELETE SET NULL;
  ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS level3_code_id uuid REFERENCES public.referral_codes(id) ON DELETE SET NULL;
  ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'link';
  ALTER TABLE public.referrals ALTER COLUMN referrer_user_id DROP NOT NULL;
  ALTER TABLE public.referrals ALTER COLUMN referred_user_id DROP NOT NULL;
  ALTER TABLE public.referrals DROP CONSTRAINT IF EXISTS referrals_referred_user_id_key;

  ALTER TABLE public.referral_commissions ADD COLUMN IF NOT EXISTS beneficiary_code_id uuid REFERENCES public.referral_codes(id) ON DELETE CASCADE;
  ALTER TABLE public.referral_commissions ALTER COLUMN beneficiary_user_id DROP NOT NULL;
  ALTER TABLE public.referral_commissions DROP CONSTRAINT IF EXISTS referral_commissions_level_check;
  ALTER TABLE public.referral_commissions ADD CONSTRAINT referral_commissions_level_check CHECK (level IN (1,2,3));
  ALTER TABLE public.referral_codes ADD COLUMN IF NOT EXISTS l3_pct numeric(5,2);
  ALTER TABLE public.referral_invoice_lines ADD COLUMN IF NOT EXISTS code_id uuid REFERENCES public.referral_codes(id) ON DELETE SET NULL;
END $$;

-- Dotychczasowe linki są prywatne; saldo prywatne nie pomniejsza faktury firmy (od tego jest link firmy)
UPDATE public.referral_codes SET credit_company_id = NULL WHERE company_id IS NULL AND credit_company_id IS NOT NULL;
UPDATE public.referral_codes SET credit_company_id = company_id WHERE company_id IS NOT NULL;
UPDATE public.referrals r SET referrer_code_id = c.id FROM public.referral_codes c
 WHERE r.referrer_code_id IS NULL AND c.company_id IS NULL AND c.user_id = r.referrer_user_id;
UPDATE public.referrals r SET level2_code_id = c.id FROM public.referral_codes c
 WHERE r.level2_code_id IS NULL AND r.level2_user_id IS NOT NULL AND c.company_id IS NULL AND c.user_id = r.level2_user_id;
UPDATE public.referral_commissions m SET beneficiary_code_id = c.id FROM public.referral_codes c
 WHERE m.beneficiary_code_id IS NULL AND c.company_id IS NULL AND c.user_id = m.beneficiary_user_id;
UPDATE public.referral_invoice_lines l SET code_id = c.id FROM public.referral_codes c
 WHERE l.code_id IS NULL AND l.user_id IS NOT NULL AND c.company_id IS NULL AND c.user_id = l.user_id;

CREATE UNIQUE INDEX IF NOT EXISTS referral_codes_private_uq ON public.referral_codes (user_id) WHERE company_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS referral_codes_company_uq ON public.referral_codes (company_id) WHERE company_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS referrals_company_uq ON public.referrals (referred_company_id) WHERE referred_company_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS referrals_user_only_uq ON public.referrals (referred_user_id) WHERE referred_company_id IS NULL AND referred_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referrals_referrer_code ON public.referrals (referrer_code_id);
CREATE INDEX IF NOT EXISTS idx_referrals_level3_code ON public.referrals (level3_code_id) WHERE level3_code_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referrals_level2_code ON public.referrals (level2_code_id) WHERE level2_code_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referral_commissions_code ON public.referral_commissions (beneficiary_code_id, status);
CREATE INDEX IF NOT EXISTS idx_referral_invoice_lines_code ON public.referral_invoice_lines (code_id) WHERE code_id IS NOT NULL;

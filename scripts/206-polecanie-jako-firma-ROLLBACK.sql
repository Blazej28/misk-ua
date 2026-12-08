-- ROLLBACK UA 206 (PL 223): wraca do jednego linku na osobę. Usuwa linki firm (z ich prowizjami i poleceniami przypisanymi ręcznie
-- bez osoby), nowe kolumny i indeksy. Faktury MiSK zostają bez zmian.
DELETE FROM public.referral_codes WHERE company_id IS NOT NULL;
DELETE FROM public.referrals WHERE referred_user_id IS NULL OR referrer_user_id IS NULL;
DELETE FROM public.referral_commissions WHERE beneficiary_user_id IS NULL OR level = 3;
ALTER TABLE public.referral_commissions DROP CONSTRAINT IF EXISTS referral_commissions_level_check;
ALTER TABLE public.referral_commissions ADD CONSTRAINT referral_commissions_level_check CHECK (level IN (1,2));
ALTER TABLE public.referral_codes DROP COLUMN IF EXISTS l3_pct;
DROP INDEX IF EXISTS public.idx_referrals_level3_code;
DROP INDEX IF EXISTS public.referral_codes_private_uq;
DROP INDEX IF EXISTS public.referral_codes_company_uq;
DROP INDEX IF EXISTS public.referrals_company_uq;
DROP INDEX IF EXISTS public.referrals_user_only_uq;
DROP INDEX IF EXISTS public.idx_referrals_referrer_code;
DROP INDEX IF EXISTS public.idx_referrals_level2_code;
DROP INDEX IF EXISTS public.idx_referral_commissions_code;
DROP INDEX IF EXISTS public.idx_referral_invoice_lines_code;
ALTER TABLE public.referral_invoice_lines DROP COLUMN IF EXISTS code_id;
ALTER TABLE public.referral_commissions DROP COLUMN IF EXISTS beneficiary_code_id;
ALTER TABLE public.referral_commissions ALTER COLUMN beneficiary_user_id SET NOT NULL;
ALTER TABLE public.referrals DROP COLUMN IF EXISTS referrer_code_id, DROP COLUMN IF EXISTS level2_code_id, DROP COLUMN IF EXISTS level3_code_id, DROP COLUMN IF EXISTS source;
DELETE FROM public.referrals a USING public.referrals b WHERE a.referred_user_id = b.referred_user_id AND a.created_at > b.created_at;
ALTER TABLE public.referrals ALTER COLUMN referrer_user_id SET NOT NULL;
ALTER TABLE public.referrals ALTER COLUMN referred_user_id SET NOT NULL;
ALTER TABLE public.referrals ADD CONSTRAINT referrals_referred_user_id_key UNIQUE (referred_user_id);
ALTER TABLE public.referral_codes DROP CONSTRAINT IF EXISTS referral_codes_pkey;
ALTER TABLE public.referral_codes DROP COLUMN IF EXISTS company_id, DROP COLUMN IF EXISTS id;
ALTER TABLE public.referral_codes ADD CONSTRAINT referral_codes_pkey PRIMARY KEY (user_id);

ALTER TABLE public.referral_codes DROP CONSTRAINT IF EXISTS referral_codes_partner_chk;
ALTER TABLE public.referral_codes DROP COLUMN IF EXISTS partner_since;
ALTER TABLE public.referral_codes DROP COLUMN IF EXISTS partner_months;
ALTER TABLE public.referral_codes DROP COLUMN IF EXISTS partner_pct;

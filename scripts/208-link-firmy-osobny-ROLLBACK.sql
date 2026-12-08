-- ROLLBACK UA 208 (PL 225): jeden link na firmę. Polecenia, prowizje i odliczenia z dodatkowych linków firmy
-- przechodzą na najstarszy link tej firmy, dodatkowe linki są usuwane, link firmy znów bez osoby.
CREATE TEMP TABLE rc_extra AS
SELECT id, keep_id FROM (
  SELECT id, first_value(id) OVER (PARTITION BY company_id ORDER BY created_at, id) AS keep_id
    FROM public.referral_codes WHERE company_id IS NOT NULL
) x WHERE id <> keep_id;

UPDATE public.referrals r SET referrer_code_id = e.keep_id FROM rc_extra e WHERE r.referrer_code_id = e.id;
UPDATE public.referrals r SET level2_code_id = e.keep_id FROM rc_extra e WHERE r.level2_code_id = e.id;
UPDATE public.referrals r SET level3_code_id = e.keep_id FROM rc_extra e WHERE r.level3_code_id = e.id;
UPDATE public.referral_commissions m SET beneficiary_code_id = e.keep_id FROM rc_extra e WHERE m.beneficiary_code_id = e.id;
UPDATE public.referral_invoice_lines l SET code_id = e.keep_id FROM rc_extra e WHERE l.code_id = e.id;
DELETE FROM public.referral_codes WHERE id IN (SELECT id FROM rc_extra);
DROP TABLE rc_extra;

UPDATE public.referral_codes SET user_id = NULL WHERE company_id IS NOT NULL;
DROP INDEX IF EXISTS public.referral_codes_company_user_uq;
DROP INDEX IF EXISTS public.idx_referral_codes_company;
CREATE UNIQUE INDEX IF NOT EXISTS referral_codes_company_uq ON public.referral_codes (company_id) WHERE company_id IS NOT NULL;

-- UA 208 (PL 225): Program polecający – osobny link „jako firma” dla każdej osoby (decyzja użytkownika 8.12.2026).
--   Każda osoba w firmie (poza księgową) ma własny link prywatny i własny link firmy; prowizje z linków firmy
--   pomniejszają fakturę MiSK firmy, ale każdy widzi tylko swoje polecenia.
--   Istniejące linki firm bez osoby (user_id puste) dostają Właściciela firmy (najstarszy wpis company_owner).
-- Wycofanie: 208-link-firmy-osobny-ROLLBACK.sql
UPDATE public.referral_codes rc
   SET user_id = (
     SELECT cu.user_id FROM public.company_users cu
      WHERE cu.company_id = rc.company_id AND cu.role = 'company_owner'
      ORDER BY cu.created_at NULLS LAST, cu.user_id
      LIMIT 1)
 WHERE rc.company_id IS NOT NULL AND rc.user_id IS NULL;

DROP INDEX IF EXISTS public.referral_codes_company_uq;
CREATE UNIQUE INDEX IF NOT EXISTS referral_codes_company_user_uq ON public.referral_codes (company_id, user_id) WHERE company_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referral_codes_company ON public.referral_codes (company_id) WHERE company_id IS NOT NULL;

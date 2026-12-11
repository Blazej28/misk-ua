-- Program polecający: stawka partnerska linku (np. agencja reklamowa opłacająca kampanie).
-- Poziom 1 liczony po partner_pct przez partner_months miesięcy od przyjścia każdej firmy z linku,
-- dla poleceń od partner_since; potem zwykła stawka. Pusty partner_pct = brak stawki partnerskiej.
ALTER TABLE public.referral_codes ADD COLUMN IF NOT EXISTS partner_pct numeric(5,2);
ALTER TABLE public.referral_codes ADD COLUMN IF NOT EXISTS partner_months integer;
ALTER TABLE public.referral_codes ADD COLUMN IF NOT EXISTS partner_since date;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'referral_codes_partner_chk') THEN
    ALTER TABLE public.referral_codes ADD CONSTRAINT referral_codes_partner_chk
      CHECK (partner_pct IS NULL OR (partner_pct >= 0 AND partner_pct <= 50 AND partner_months BETWEEN 1 AND 120));
  END IF;
END $$;

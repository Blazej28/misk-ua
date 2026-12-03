-- 144: zwolnienia lekarskie (L4) w Nieobecnościach – dane do raportu ZUS RSA i do DRA blok V
ALTER TABLE public.absences
  ADD COLUMN IF NOT EXISTS zla_number text,            -- seria i numer e-ZLA
  ADD COLUMN IF NOT EXISTS zla_letter text,            -- kod literowy z zaświadczenia (A–E)
  ADD COLUMN IF NOT EXISTS sick_cause text,            -- standard / hospital / pregnancy / commute_accident / work_accident / donor
  ADD COLUMN IF NOT EXISTS rsa_code text,              -- kod świadczenia / przerwy do RSA (331, 313, 314, 111, 151…)
  ADD COLUMN IF NOT EXISTS pay_rate numeric(5,2),      -- procent podstawy (80, 100, 70)
  ADD COLUMN IF NOT EXISTS benefit_base numeric(12,2), -- podstawa wymiaru (miesięczna, po odliczeniu składek)
  ADD COLUMN IF NOT EXISTS amount numeric(12,2),       -- kwota świadczenia
  ADD COLUMN IF NOT EXISTS paid_by text,               -- payer / zus
  ADD COLUMN IF NOT EXISTS paid_on date;               -- data wypłaty (miesiąc raportu RSA)

-- płatnik wypłaca zasiłki sam (ponad 20 ubezpieczonych do zasiłków) – DRA blok V
ALTER TABLE public.zus_client_settings
  ADD COLUMN IF NOT EXISTS pays_benefits boolean NOT NULL DEFAULT false;

-- nieobecność nieusprawiedliwiona (kod RSA 151)
ALTER TABLE public.absences DROP CONSTRAINT IF EXISTS absences_absence_type_check;
ALTER TABLE public.absences ADD CONSTRAINT absences_absence_type_check
  CHECK (absence_type = ANY (ARRAY['vacation','sick_leave','unpaid','parental','sabbatical','other','unexcused']));

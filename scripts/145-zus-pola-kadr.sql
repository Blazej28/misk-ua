-- 145: pola ZUS w Kadrach – kod tytułu (emerytura/renta, niepełnosprawność), ulgi w FP i FGŚP,
-- inny tytuł do ubezpieczeń (zgłoszenie ZZA, tylko zdrowotna) i dokument tożsamości dla osób bez PESEL
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS zus_pension_right text,   -- 0 brak, 1 emerytura, 2 renta
  ADD COLUMN IF NOT EXISTS zus_disability text,      -- 0 brak, 1 lekki, 2 umiarkowany, 3 znaczny
  ADD COLUMN IF NOT EXISTS fp_relief text,           -- unemployed_50 / after_parental / under_30
  ADD COLUMN IF NOT EXISTS fp_relief_until date,
  ADD COLUMN IF NOT EXISTS id_doc_type text,         -- 1 dowód osobisty, 2 paszport
  ADD COLUMN IF NOT EXISTS id_doc_number text;

ALTER TABLE public.attendance_workers
  ADD COLUMN IF NOT EXISTS zus_pension_right text,
  ADD COLUMN IF NOT EXISTS zus_disability text,
  ADD COLUMN IF NOT EXISTS fp_relief text,
  ADD COLUMN IF NOT EXISTS fp_relief_until date,
  ADD COLUMN IF NOT EXISTS other_title boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS id_doc_type text,
  ADD COLUMN IF NOT EXISTS id_doc_number text;

-- zgłoszenia ZZA (tylko ubezpieczenie zdrowotne)
ALTER TABLE public.zus_registrations DROP CONSTRAINT IF EXISTS zus_registrations_kind_check;
ALTER TABLE public.zus_registrations ADD CONSTRAINT zus_registrations_kind_check CHECK (kind IN ('zua', 'zwua', 'zza'));

-- 248: розділи обліку, увімкнені вручну попри форму фірми
-- Ustawienia programu → «Облік за формою фірми» → «Показати в меню».
-- Розділи, що не стосуються форми фірми, у меню не показуються взагалі; тут – увімкнені вручну (kpir, pelna, cit, pit, vat).
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS scope_sections_on text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.companies.scope_sections_on IS
  'Розділи обліку, показані в меню попри форму фірми: kpir, pelna, cit, pit, vat (налаштування програми).';

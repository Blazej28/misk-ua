-- 141: Plik KEDU (DRA) w „ZUS klientów”: PESEL właściciela JDG do bloku II deklaracji i wybrany kod tytułu ubezpieczenia.
-- Tylko serwer (service role); tabela z 140 ma RLS bez polityk.
ALTER TABLE public.zus_client_settings ADD COLUMN IF NOT EXISTS owner_pesel text CHECK (owner_pesel IS NULL OR owner_pesel ~ '^\d{11}$');
ALTER TABLE public.zus_client_settings ADD COLUMN IF NOT EXISTS title_code text CHECK (title_code IS NULL OR title_code IN ('0510', '0570', '0590', '0540'));
ALTER TABLE public.zus_months ADD COLUMN IF NOT EXISTS kedu_generated_at timestamptz;
-- wiersz miesiąca może powstać przy pobraniu pliku, zanim DRA zostanie oznaczona jako wysłana
ALTER TABLE public.zus_months ALTER COLUMN declared_at DROP NOT NULL;
ALTER TABLE public.zus_months ALTER COLUMN declared_at DROP DEFAULT;

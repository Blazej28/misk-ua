-- 142: Plik KEDU (DRA + RCA) w „ZUS klientów”: stopa składki wypadkowej płatnika (spółki i firmy z pracownikami).
-- Pusta = z ustawień ZUS właściciela w KPiR, a gdy ich brak 1,67%.
ALTER TABLE public.zus_client_settings ADD COLUMN IF NOT EXISTS accident_rate numeric(4,2) CHECK (accident_rate IS NULL OR (accident_rate > 0 AND accident_rate < 10));

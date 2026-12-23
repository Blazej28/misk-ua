-- UA: ставка єдиного податку 3 групи 5% (без ПДВ) і 3% (з ПДВ).
-- Dotychczasowy warunek miał tylko polskie stawki ryczałtu, więc 5% nie dało się zapisać.
-- Stare stawki zostają dozwolone, żeby migracja nie odrzuciła istniejących wierszy.
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_ryczalt_rate_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_ryczalt_rate_check
  CHECK (ryczalt_rate IS NULL OR ryczalt_rate = ANY (ARRAY[2, 3, 5, 5.5, 8.5, 10, 12, 12.5, 14, 15, 17]::numeric[]));

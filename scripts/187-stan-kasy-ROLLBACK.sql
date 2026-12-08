-- Wycofanie 187 (UA): usuwa tabelę wpisów kasy (stan początkowy, ręczne KP/KW, „Nie licz”, „Licz do kasy”).
-- Faktury i wyciągi zostają bez zmian. Zakładka „Каса” pokaże komunikat o braku tabeli.
DROP TABLE IF EXISTS public.company_cash_entries;

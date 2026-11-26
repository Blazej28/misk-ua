-- 073: Kolor firmy (własna kolorystyka programu) i prośby z „Spersonalizuj demo”.
-- Zmiany wyłącznie addytywne. Cofnięcie: 073-kolor-firmy-i-personalizacja-demo-ROLLBACK.sql

-- Kolor przewodni programu dla firmy (#rrggbb). NULL = standardowa kolorystyka MiSKA.
alter table public.companies add column if not exists brand_color text;

-- Prośby z „Spersonalizuj demo”: opis potrzeb, włączone funkcje, brakujące funkcje, kolor (lista wpisów)
alter table public.demo_leads add column if not exists personalization jsonb;

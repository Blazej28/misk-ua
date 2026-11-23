-- 040: moduły dodatkowe firmy (włącz / wyłącz w Ustawieniach programu)
-- Lista WYŁĄCZONYCH modułów, np. {projects,warehouse}. Pusta = wszystko włączone,
-- więc istniejące firmy niczego nie tracą. Wyłączenie modułu nie kasuje jego danych.
-- Można uruchomić wielokrotnie. Wycofanie: 040-moduly-firmy-ROLLBACK.sql

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS disabled_modules text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.companies.disabled_modules IS
  'Wyłączone moduły dodatkowe (recurring, projects, warehouse, hr, reports, insurance, whatsapp, si_msk, vehicles). Pusta lista = wszystko włączone.';

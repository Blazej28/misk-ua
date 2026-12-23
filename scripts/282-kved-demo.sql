-- 282: код КВЕД (43.33) замість польського PKD (43.33.Z) у картці компанії, країна продавця – Україна.
-- Без цього база відхиляла кожну демо-компанію: companies_pkd_main_check вимагав літеру на кінці.

ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_pkd_main_check;

UPDATE public.companies
   SET pkd_main = left(pkd_main, 5)
 WHERE pkd_main ~ '^[0-9]{2}\.[0-9]{2}\.[A-Z]$';

ALTER TABLE public.companies
  ADD CONSTRAINT companies_pkd_main_check
  CHECK (pkd_main IS NULL OR pkd_main ~ '^[0-9]{2}\.[0-9]{2}$');

-- Налаштування рахунків зберігали країну «PL» як значення за замовчуванням
UPDATE public.invoice_settings SET seller_country = 'UA' WHERE seller_country = 'PL';

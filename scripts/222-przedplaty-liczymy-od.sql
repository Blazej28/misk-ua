-- 222: Передоплати постачальникам – дата «Рахуємо від» (старт з нуля)
--   supplier_prepaid_accounts.start_date – рахунки постачальника, виписані раніше, закриваються як оплачені до старту,
--   баланс передоплати рахується лише з поповнень від цієї дати. NULL = як раніше (від першого поповнення).
-- Нічого не видаляється. Можна запускати повторно. Відкат: 222-przedplaty-liczymy-od-ROLLBACK.sql
begin;
alter table public.supplier_prepaid_accounts add column if not exists start_date date;
comment on column public.supplier_prepaid_accounts.start_date is 'Рахуємо від: старіші рахунки закрито під час старту, баланс з нуля від цієї дати';
commit;

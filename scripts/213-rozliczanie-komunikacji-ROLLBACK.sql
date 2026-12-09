-- ROLLBACK UA 213: rozliczanie komunikacji firm z klientami (28E).
-- Usuwa tabele salda, pakietów, cennika i księgi (z danymi) oraz nowe kolumny w customer_messages i customer_comm_channels.
-- Wiadomości i numery z 209 zostają.
BEGIN;
DROP FUNCTION IF EXISTS public.comm_package_return(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.comm_package_take(TEXT, TEXT, TEXT, INTEGER, TEXT, UUID);
DROP FUNCTION IF EXISTS public.comm_wallet_apply(TEXT, TEXT, NUMERIC, TEXT, TEXT, BOOLEAN, BOOLEAN, UUID, UUID, JSONB, TEXT, TEXT);
DROP TABLE IF EXISTS public.comm_ledger;
DROP TABLE IF EXISTS public.comm_topup_requests;
DROP TABLE IF EXISTS public.comm_company_packages;
DROP TABLE IF EXISTS public.comm_packages;
DROP TABLE IF EXISTS public.comm_wallets;
DROP TABLE IF EXISTS public.comm_rates;
DROP TABLE IF EXISTS public.comm_plans;
DROP INDEX IF EXISTS public.idx_customer_messages_bill;
DROP INDEX IF EXISTS public.idx_customer_messages_api_sent;
ALTER TABLE public.customer_messages
  DROP COLUMN IF EXISTS bill_status, DROP COLUMN IF EXISTS bill_plan, DROP COLUMN IF EXISTS bill_category,
  DROP COLUMN IF EXISTS bill_country, DROP COLUMN IF EXISTS bill_units, DROP COLUMN IF EXISTS bill_hold,
  DROP COLUMN IF EXISTS bill_price, DROP COLUMN IF EXISTS bill_package_id, DROP COLUMN IF EXISTS provider_cost,
  DROP COLUMN IF EXISTS provider_cost_currency, DROP COLUMN IF EXISTS provider_cost_source, DROP COLUMN IF EXISTS provider_billable;
ALTER TABLE public.customer_comm_channels
  DROP COLUMN IF EXISTS number_cost, DROP COLUMN IF EXISTS number_cost_currency, DROP COLUMN IF EXISTS number_price;
DELETE FROM public.system_settings WHERE key = 'comm_billing';
COMMIT;

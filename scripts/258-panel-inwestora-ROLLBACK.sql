-- ROLLBACK panelu inwestora (usuwa udziałowców, wkłady/wypłaty i granty)
BEGIN;
DROP TABLE IF EXISTS public.investor_flows;
DROP TABLE IF EXISTS public.company_grants;
DROP TABLE IF EXISTS public.investor_stakes;
COMMIT;

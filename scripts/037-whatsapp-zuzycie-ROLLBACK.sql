-- Wycofanie 037: usuwa cennik zużycia, dziennik tokenów AI i ustawienia zużycia w harmonogramach.
-- Wystawione już faktury (z pozycjami zużycia) zostają bez zmian.
BEGIN;
DROP INDEX IF EXISTS public.whatsapp_messages_company_created_idx;
DROP INDEX IF EXISTS public.ai_assistant_usage_company_created_idx;
DROP TABLE IF EXISTS public.ai_token_usage;
ALTER TABLE public.recurring_invoices DROP COLUMN IF EXISTS usage_items, DROP COLUMN IF EXISTS usage_company_id;
DROP TABLE IF EXISTS public.usage_pricing;
COMMIT;

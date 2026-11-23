-- 037: rozliczanie zużycia (WhatsApp, tokeny AI, faktury) w fakturach cyklicznych
-- 1) cennik zużycia firmy, która wystawia faktury cykliczne (edytowalny w Ustawieniach faktur cyklicznych)
-- 2) harmonogram faktury cyklicznej może doliczać zużycie wybranej firmy-klienta za poprzedni miesiąc
-- 3) dziennik tokenów AI z funkcji innych niż SI MSK (SI MSK ma już ai_assistant_usage)
-- Cofnięcie: 037-whatsapp-zuzycie-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.usage_pricing (
  company_id text PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  sales_invoice_price numeric(12,4) NOT NULL DEFAULT 0,
  cost_invoice_price numeric(12,4) NOT NULL DEFAULT 0,
  whatsapp_in_price numeric(12,4) NOT NULL DEFAULT 0,
  whatsapp_out_price numeric(12,4) NOT NULL DEFAULT 0,
  ai_1k_tokens_price numeric(12,4) NOT NULL DEFAULT 0,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.usage_pricing ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.recurring_invoices
  ADD COLUMN IF NOT EXISTS usage_company_id text REFERENCES public.companies(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS usage_items text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS public.ai_token_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text,
  user_id text,
  source text NOT NULL,
  model text,
  input_tokens integer,
  output_tokens integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ai_token_usage ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS ai_token_usage_company_created_idx ON public.ai_token_usage (company_id, created_at);
CREATE INDEX IF NOT EXISTS ai_assistant_usage_company_created_idx ON public.ai_assistant_usage (company_id, created_at);
CREATE INDEX IF NOT EXISTS whatsapp_messages_company_created_idx ON public.whatsapp_messages (company_id, created_at);

COMMIT;

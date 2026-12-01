-- 105: faktury z maila. Każda firma ma adres <token>@faktury.mojasuperksiegowa.pl (Faktury → Zakupy →
-- „Przekazywanie faktur z maila”); maile przychodzą z Resend (webhook /api/email/inbound).
BEGIN;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS invoice_inbox_token text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_companies_invoice_inbox_token ON public.companies (invoice_inbox_token) WHERE invoice_inbox_token IS NOT NULL;
-- Dziennik odebranych maili: provider_id = „<id maila w Resend>:<firma>”, żeby ponowiony webhook nie dublował dokumentów
CREATE TABLE IF NOT EXISTS public.email_inbound_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id text NOT NULL UNIQUE,
  company_id text NOT NULL,
  from_email text,
  subject text,
  attachments integer NOT NULL DEFAULT 0,
  saved integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'processing',
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_email_inbound_log_company ON public.email_inbound_log (company_id, created_at DESC);
-- Dostęp tylko przez serwer (klucz service role); bez polityk dla zwykłych użytkowników.
ALTER TABLE public.email_inbound_log ENABLE ROW LEVEL SECURITY;
COMMIT;

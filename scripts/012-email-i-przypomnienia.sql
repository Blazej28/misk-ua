-- ============================================================
-- 012: Wysyłka faktur e-mailem, link do faktury, przypomnienia o płatności
--   sales_invoices.share_token          – publiczny link do podglądu faktury (/f/<token>)
--   sales_invoices.last_emailed_at      – ostatnia wysyłka e-mailem
--   sales_invoices.last_reminder_at / reminders_sent – przypomnienia
--   invoice_settings.*                  – szablony e-mail i reguły przypomnień
--   invoice_emails                      – historia wysłanych wiadomości
-- Idempotentny.
-- ============================================================
BEGIN;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS share_token text;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS last_emailed_at timestamptz;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS last_reminder_at timestamptz;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS reminders_sent integer NOT NULL DEFAULT 0;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS reminders_disabled boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_invoices_share_token ON public.sales_invoices(share_token) WHERE share_token IS NOT NULL;

ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS email_subject text;
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS email_body text;
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS email_reply_to text;
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS email_copy_to_self boolean NOT NULL DEFAULT false;
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS reminders_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS reminder_before_days integer NOT NULL DEFAULT 3;
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS reminder_after_days integer[] NOT NULL DEFAULT '{1,7,14}';
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS reminder_subject text;
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS reminder_body text;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.invoice_emails (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      invoice_id uuid REFERENCES public.sales_invoices(id) ON DELETE CASCADE,
      kind text NOT NULL DEFAULT 'invoice' CHECK (kind IN ('invoice', 'reminder', 'demand')),
      to_email text NOT NULL,
      cc text,
      subject text NOT NULL,
      body text,
      status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed')),
      provider_id text,
      error text,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
END $$;
CREATE INDEX IF NOT EXISTS idx_invoice_emails_invoice ON public.invoice_emails(invoice_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoice_emails_company ON public.invoice_emails(company_id, created_at DESC);
ALTER TABLE public.invoice_emails ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'invoice_emails' AND policyname = 'Service role full access on invoice_emails') THEN
    CREATE POLICY "Service role full access on invoice_emails" ON public.invoice_emails FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;
COMMIT;

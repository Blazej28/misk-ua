-- 050: faktura sprzedaży z protokołu odbioru (WhatsApp i aplikacja)
--  * whatsapp_pending_invoices: szkic faktury odczytany z protokołu, czekający na „TAK” / „NIE” na WhatsAppie
--    (bez potwierdzenia faktura nie jest wystawiana)
--  * sales_invoices.source_protocol: dane odczytane z protokołu (okres, umowa, data protokołu) do podglądu
-- Nie zmienia istniejących danych. Wycofanie: scripts/050-faktury-z-protokolu-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.whatsapp_pending_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES public.sales_invoices(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  phone text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'issued', 'cancelled', 'expired')),
  result text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE INDEX IF NOT EXISTS whatsapp_pending_invoices_open_idx
  ON public.whatsapp_pending_invoices (user_id, created_at DESC) WHERE status = 'pending';
ALTER TABLE public.whatsapp_pending_invoices ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS source_protocol jsonb;

COMMIT;

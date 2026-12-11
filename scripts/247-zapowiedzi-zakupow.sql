-- Zapowiedzi zakupów (11.12.2026): pracownik po wyjściu ze sklepu nagrywa głosówkę albo pisze na WhatsAppie / w czacie MiSKI
-- („byłem w Bricomanie, zakupy za 368,49 zł na budowę X; kołki ok. 95 zł na budowę Y”). Zapowiedź NIE jest kosztem –
-- koszt przychodzi z faktury. Gdy faktura zakupowa przyjdzie (e-mail, zdjęcie, import), automat łączy ją z zapowiedzią
-- po sprzedawcy, kwocie brutto i dacie: pewne dopasowanie opisuje fakturę (projekt, podział pozycji), niepewne – podpowiedź w „Do opisu”.
-- Tylko serwer (RLS bez polityk). Idempotentny. Wycofanie: 247-zapowiedzi-zakupow-ROLLBACK.sql

CREATE TABLE IF NOT EXISTS public.purchase_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL,
  user_id text,
  user_name text,
  channel text NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp', 'app')),
  voice_message_ids text[] NOT NULL DEFAULT '{}',
  transcript text NOT NULL DEFAULT '',
  seller text,
  gross_amount numeric(15,2),
  currency text,
  purchase_date date NOT NULL DEFAULT CURRENT_DATE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  project_text text,
  -- część zakupów na inny projekt: [{ "item": "kołki", "amount": 95, "project_id": "…", "project_text": "budowa Nowaka" }]
  splits jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'suggested', 'matched', 'cancelled')),
  invoice_id uuid REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL,
  matched_auto boolean NOT NULL DEFAULT false,
  matched_at timestamptz,
  matched_by text,
  match_note text,
  -- stan faktury przed opisem (do „Cofnij”)
  applied jsonb,
  rejected_invoice_ids uuid[] NOT NULL DEFAULT '{}',
  reminded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_purchase_notices_company_status ON public.purchase_notices (company_id, status, purchase_date DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_notices_invoice ON public.purchase_notices (invoice_id) WHERE invoice_id IS NOT NULL;

ALTER TABLE public.purchase_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.purchase_notices FROM anon, authenticated;

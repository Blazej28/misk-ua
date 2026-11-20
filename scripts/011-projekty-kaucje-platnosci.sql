-- 010: projekty, płatności częściowe, kaucja gwarancyjna, załączniki (protokół przerobowy)
-- Tylko dodaje tabele i kolumny. Można uruchomić wielokrotnie.

-- Projekty: paczka faktur, data zakończenia, przypomnienie o zwrocie kaucji
CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  buyer_name text,
  buyer_nip text,
  contract_number text,
  start_date date,
  end_date date,
  retention_percent numeric(5,2),
  reminder_years int NOT NULL DEFAULT 0 CHECK (reminder_years >= 0),
  reminder_months int NOT NULL DEFAULT 0 CHECK (reminder_months >= 0),
  retention_due_date date,
  reminder_sent_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','finished','settled')),
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_projects_company ON public.projects(company_id);
CREATE INDEX IF NOT EXISTS idx_projects_due ON public.projects(retention_due_date) WHERE reminder_sent_at IS NULL;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

-- Kolumny w fakturach sprzedaży (wystawione w aplikacji i pobrane z KSeF)
ALTER TABLE public.sales_invoices
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS retention_amount numeric(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS retention_due_date date,
  ADD COLUMN IF NOT EXISTS retention_released_at date,
  ADD COLUMN IF NOT EXISTS paid_at date;
CREATE INDEX IF NOT EXISTS idx_sales_invoices_project ON public.sales_invoices(project_id) WHERE project_id IS NOT NULL;

ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS retention_amount numeric(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS retention_due_date date,
  ADD COLUMN IF NOT EXISTS retention_released_at date;
CREATE INDEX IF NOT EXISTS idx_ksef_imported_project ON public.ksef_imported_invoices(project_id) WHERE project_id IS NOT NULL;

-- Płatności (częściowe) do faktur sprzedaży; wspólne z importem wyciągu bankowego
CREATE TABLE IF NOT EXISTS public.sales_invoice_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  invoice_id uuid REFERENCES public.sales_invoices(id) ON DELETE CASCADE,
  ksef_invoice_id uuid REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
  amount numeric(15,2) NOT NULL CHECK (amount <> 0),
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  method text NOT NULL DEFAULT 'transfer' CHECK (method IN ('transfer','cash','card','compensation','other')),
  kind text NOT NULL DEFAULT 'payment' CHECK (kind IN ('payment','retention_release')),
  note text,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','bank_file','bank_api')),
  bank_transaction_id uuid,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_invoice_payments_one_invoice CHECK (num_nonnulls(invoice_id, ksef_invoice_id) = 1)
);
CREATE INDEX IF NOT EXISTS idx_sip_invoice ON public.sales_invoice_payments(invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sip_ksef ON public.sales_invoice_payments(ksef_invoice_id) WHERE ksef_invoice_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sip_company ON public.sales_invoice_payments(company_id, payment_date);
ALTER TABLE public.sales_invoice_payments ENABLE ROW LEVEL SECURITY;

-- Załączniki do faktur sprzedaży (protokół przerobowy i inne)
CREATE TABLE IF NOT EXISTS public.sales_invoice_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  invoice_id uuid REFERENCES public.sales_invoices(id) ON DELETE CASCADE,
  ksef_invoice_id uuid REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'work_protocol' CHECK (kind IN ('work_protocol','other')),
  file_name text NOT NULL,
  storage_path text NOT NULL,
  mime_type text,
  size_bytes bigint,
  uploaded_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_invoice_attachments_one_invoice CHECK (num_nonnulls(invoice_id, ksef_invoice_id) = 1)
);
CREATE INDEX IF NOT EXISTS idx_sia_invoice ON public.sales_invoice_attachments(invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sia_ksef ON public.sales_invoice_attachments(ksef_invoice_id) WHERE ksef_invoice_id IS NOT NULL;
ALTER TABLE public.sales_invoice_attachments ENABLE ROW LEVEL SECURITY;

-- Prywatny magazyn plików na załączniki (dostęp tylko przez API aplikacji)
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('invoice-attachments', 'invoice-attachments', false, 20971520)
ON CONFLICT (id) DO NOTHING;

-- Strona powiadomień filtruje po tych kolumnach, a nie było ich w bazie
ALTER TABLE public.client_notifications
  ADD COLUMN IF NOT EXISTS assigned_to text,
  ADD COLUMN IF NOT EXISTS forwarded_to text,
  ADD COLUMN IF NOT EXISTS forwarded_by text,
  ADD COLUMN IF NOT EXISTS forwarded_at timestamptz;

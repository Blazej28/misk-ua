-- 023: niezależne dokumenty w „Moje dokumenty” (faktury spoza KSeF, paragony, polisy, notatki)
-- Każdy dokument może mieć projekt, kwotę, datę, kontrahenta, płatność (operacja z wyciągu)
-- i powiązaną polisę w „Moje polisy”. Tylko dodaje kolumny, nie zmienia danych.
-- Wycofanie: scripts/023-dokumenty-projekty-platnosci-ROLLBACK.sql

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS amount NUMERIC(15,2),
  ADD COLUMN IF NOT EXISTS currency TEXT,
  ADD COLUMN IF NOT EXISTS doc_date DATE,
  ADD COLUMN IF NOT EXISTS counterparty TEXT,
  ADD COLUMN IF NOT EXISTS bank_transaction_id UUID REFERENCES public.bank_transactions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS insurance_policy_id UUID REFERENCES public.insurance_policies(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_documents_project_id ON public.documents(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_documents_bank_transaction_id ON public.documents(bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_documents_insurance_policy_id ON public.documents(insurance_policy_id) WHERE insurance_policy_id IS NOT NULL;

-- 051: jedno wystawienie faktury naraz (znacznik issuing_at w sales_invoices).
-- Podwójne „Wystaw” pobierało dwa numery z licznika i jeden przepadał (np. FMPP/98 zamiast 97).
-- Nie zmienia istniejących danych. Wycofanie: scripts/051-blokada-wystawiania-ROLLBACK.sql
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS issuing_at timestamptz;

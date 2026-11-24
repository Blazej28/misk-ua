-- ============================================================
-- 046: Cykliczna faktura za usługi biura dla firmy-klienta
--   Harmonogram bez faktury wzorcowej: nabywca to firma w aplikacji
--   (buyer_company_id), pozycje trzymamy w service_items.
--   W nazwie pozycji „{okres}” zamienia się na miesiąc sprzedaży.
-- Idempotentny. Cofnięcie: 046-faktury-za-uslugi-biura-ROLLBACK.sql
-- ============================================================
ALTER TABLE public.recurring_invoices
  ADD COLUMN IF NOT EXISTS buyer_company_id text REFERENCES public.companies(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS service_items jsonb,
  ADD COLUMN IF NOT EXISTS buyer_email text,
  ADD COLUMN IF NOT EXISTS service_exemption_basis text;
CREATE INDEX IF NOT EXISTS idx_recurring_invoices_buyer_company ON public.recurring_invoices(buyer_company_id);

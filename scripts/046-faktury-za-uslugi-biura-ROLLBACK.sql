-- Cofnięcie 046: usuwa harmonogramy usług biura (wystawione faktury zostają) i kolumny.
DELETE FROM public.recurring_invoices WHERE buyer_company_id IS NOT NULL AND template_invoice_id IS NULL;
DROP INDEX IF EXISTS public.idx_recurring_invoices_buyer_company;
ALTER TABLE public.recurring_invoices
  DROP COLUMN IF EXISTS buyer_company_id,
  DROP COLUMN IF EXISTS service_items,
  DROP COLUMN IF EXISTS buyer_email,
  DROP COLUMN IF EXISTS service_exemption_basis;

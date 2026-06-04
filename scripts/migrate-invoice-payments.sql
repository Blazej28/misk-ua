-- ============================================================================
-- INVOICE PAYMENTS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.invoice_payments (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  invoice_id TEXT NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  amount NUMERIC(15,2) NOT NULL,
  payment_date DATE NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('transfer', 'cash', 'card', 'blik', 'online', 'other')),
  note TEXT,
  attachment_url TEXT,
  created_by TEXT NOT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================================================
-- INDEXES FOR PERFORMANCE
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_invoice_payments_invoice_id ON public.invoice_payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_payments_company_id ON public.invoice_payments(company_id);
CREATE INDEX IF NOT EXISTS idx_invoice_payments_payment_date ON public.invoice_payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_invoice_payments_created_by ON public.invoice_payments(created_by);

-- ============================================================================
-- ROW LEVEL SECURITY
-- ============================================================================
ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on invoice_payments"
ON public.invoice_payments FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view payments for their company invoices"
ON public.invoice_payments FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id = auth.uid()
  )
);

CREATE POLICY "Accountants can manage invoice payments"
ON public.invoice_payments FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id = auth.uid() 
    AND role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id = auth.uid()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id = auth.uid() 
    AND role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id = auth.uid()
  )
);

-- ============================================================================
-- TRIGGER FOR UPDATED_AT
-- ============================================================================
CREATE OR REPLACE TRIGGER update_invoice_payments_updated_at
BEFORE UPDATE ON public.invoice_payments
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();

-- ============================================================================
-- UPDATE DOCUMENTS TABLE (if not already updated)
-- ============================================================================
-- Add payment tracking fields to documents table if needed
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS payment_status TEXT DEFAULT 'unpaid';
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS remaining_amount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP WITH TIME ZONE;

-- Add constraints for payment status
ALTER TABLE public.documents ADD CONSTRAINT check_payment_status 
CHECK (payment_status IN ('unpaid', 'partially_paid', 'paid', 'overdue', 'cancelled', 'refunded'))
ON CONFLICT DO NOTHING;

-- ============================================================================
-- AUDIT TRIGGER FOR PAYMENTS
-- ============================================================================
CREATE OR REPLACE FUNCTION log_invoice_payment_change()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.activity_logs (
    company_id,
    user_id,
    action,
    description,
    related_entity_type,
    related_entity_id
  ) VALUES (
    NEW.company_id,
    NEW.created_by,
    CASE 
      WHEN TG_OP = 'INSERT' THEN 'payment_added'
      WHEN TG_OP = 'UPDATE' THEN 'payment_updated'
      WHEN TG_OP = 'DELETE' THEN 'payment_deleted'
    END,
    CASE
      WHEN TG_OP = 'INSERT' THEN 'Dodano płatność: ' || NEW.amount::text || ' PLN'
      WHEN TG_OP = 'UPDATE' THEN 'Zaktualizowano płatność na: ' || NEW.amount::text || ' PLN'
      WHEN TG_OP = 'DELETE' THEN 'Usunięto płatność: ' || OLD.amount::text || ' PLN'
    END,
    'payment',
    COALESCE(NEW.id, OLD.id)
  );
  
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER invoice_payment_audit_trigger
AFTER INSERT OR UPDATE OR DELETE ON public.invoice_payments
FOR EACH ROW
EXECUTE FUNCTION log_invoice_payment_change();

-- ============================================================================
-- VERIFY RLS IS ENABLED
-- ============================================================================
-- Run this query to verify all tables have RLS enabled:
-- SELECT tablename, rowsecurity 
-- FROM pg_tables 
-- WHERE schemaname = 'public' AND tablename IN ('invoice_payments', 'documents')
-- ORDER BY tablename;

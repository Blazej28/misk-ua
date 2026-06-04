-- Migrate: Add contractor management fields
-- Description: Adds comprehensive contractor management fields and tables for invoice module

-- Add new columns to contractors table if not exists
ALTER TABLE public.contractors ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE;
ALTER TABLE public.contractors ADD COLUMN IF NOT EXISTS regon varchar(9);
ALTER TABLE public.contractors ADD COLUMN IF NOT EXISTS country varchar(100) DEFAULT 'Polska';
ALTER TABLE public.contractors ADD COLUMN IF NOT EXISTS contact_person varchar(255);
ALTER TABLE public.contractors ADD COLUMN IF NOT EXISTS default_payment_days integer DEFAULT 14;
ALTER TABLE public.contractors ADD COLUMN IF NOT EXISTS default_currency varchar(3) DEFAULT 'PLN';
ALTER TABLE public.contractors ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE public.contractors ADD COLUMN IF NOT EXISTS is_customer boolean DEFAULT true;
ALTER TABLE public.contractors ADD COLUMN IF NOT EXISTS is_supplier boolean DEFAULT false;
ALTER TABLE public.contractors ADD COLUMN IF NOT EXISTS updated_at timestamp with time zone DEFAULT now();

-- Create indexes for common queries
CREATE INDEX IF NOT EXISTS idx_contractors_company_id ON public.contractors(company_id);
CREATE INDEX IF NOT EXISTS idx_contractors_company_id_name ON public.contractors(company_id, name);
CREATE INDEX IF NOT EXISTS idx_contractors_nip ON public.contractors(nip);
CREATE INDEX IF NOT EXISTS idx_contractors_is_customer ON public.contractors(company_id, is_customer);
CREATE INDEX IF NOT EXISTS idx_contractors_is_supplier ON public.contractors(company_id, is_supplier);

-- Create view for contractor statistics
CREATE OR REPLACE VIEW contractor_statistics AS
SELECT 
  c.id,
  c.company_id,
  c.name,
  COUNT(DISTINCT i.id) as invoice_count,
  COUNT(DISTINCT CASE WHEN i.payment_status = 'paid' THEN i.id END) as paid_invoice_count,
  COUNT(DISTINCT CASE WHEN i.payment_status IN ('unpaid', 'partially_paid', 'overdue') THEN i.id END) as unpaid_invoice_count,
  SUM(CASE WHEN i.status != 'cancelled' THEN i.gross_amount ELSE 0 END)::decimal as total_gross_amount,
  SUM(CASE WHEN i.status != 'cancelled' THEN (i.paid_amount) ELSE 0 END)::decimal as total_paid_amount,
  SUM(CASE WHEN i.status != 'cancelled' THEN (i.remaining_amount) ELSE 0 END)::decimal as total_remaining_amount,
  MAX(i.created_at) as last_invoice_date
FROM public.contractors c
LEFT JOIN public.invoices i ON c.id = i.contractor_id AND i.company_id = c.company_id
GROUP BY c.id, c.company_id, c.name;

-- Create trigger for updated_at
CREATE OR REPLACE FUNCTION update_contractor_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS contractors_updated_at_trigger ON public.contractors;
CREATE TRIGGER contractors_updated_at_trigger
BEFORE UPDATE ON public.contractors
FOR EACH ROW
EXECUTE FUNCTION update_contractor_updated_at();

-- Create audit logging for contractor changes
CREATE TABLE IF NOT EXISTS public.contractor_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contractor_id uuid REFERENCES public.contractors(id) ON DELETE CASCADE,
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  action varchar(50) NOT NULL, -- created, updated, deleted
  old_values jsonb,
  new_values jsonb,
  changed_by uuid,
  created_at timestamp with time zone DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contractor_audit_logs_contractor_id ON public.contractor_audit_logs(contractor_id);
CREATE INDEX IF NOT EXISTS idx_contractor_audit_logs_company_id ON public.contractor_audit_logs(company_id);
CREATE INDEX IF NOT EXISTS idx_contractor_audit_logs_created_at ON public.contractor_audit_logs(created_at);

-- Create trigger for audit logging
CREATE OR REPLACE FUNCTION log_contractor_changes()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.contractor_audit_logs (
    contractor_id,
    company_id,
    action,
    old_values,
    new_values
  ) VALUES (
    COALESCE(NEW.id, OLD.id),
    COALESCE(NEW.company_id, OLD.company_id),
    CASE
      WHEN TG_OP = 'INSERT' THEN 'created'
      WHEN TG_OP = 'UPDATE' THEN 'updated'
      WHEN TG_OP = 'DELETE' THEN 'deleted'
    END,
    CASE WHEN TG_OP = 'DELETE' THEN row_to_json(OLD) ELSE NULL END,
    CASE WHEN TG_OP != 'DELETE' THEN row_to_json(NEW) ELSE NULL END
  );
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS contractors_audit_trigger ON public.contractors;
CREATE TRIGGER contractors_audit_trigger
AFTER INSERT OR UPDATE OR DELETE ON public.contractors
FOR EACH ROW
EXECUTE FUNCTION log_contractor_changes();

-- Enable RLS on contractors if not already enabled
ALTER TABLE public.contractors ENABLE ROW LEVEL SECURITY;

-- Create RLS policy for contractors (users can only see contractors of their companies)
DROP POLICY IF EXISTS "Users can view contractors of their companies" ON public.contractors;
CREATE POLICY "Users can view contractors of their companies"
  ON public.contractors FOR SELECT
  USING (
    company_id IN (
      SELECT company_id FROM public.company_users 
      WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can insert contractors to their companies" ON public.contractors;
CREATE POLICY "Users can insert contractors to their companies"
  ON public.contractors FOR INSERT
  WITH CHECK (
    company_id IN (
      SELECT company_id FROM public.company_users 
      WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can update contractors of their companies" ON public.contractors;
CREATE POLICY "Users can update contractors of their companies"
  ON public.contractors FOR UPDATE
  USING (
    company_id IN (
      SELECT company_id FROM public.company_users 
      WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can delete contractors of their companies" ON public.contractors;
CREATE POLICY "Users can delete contractors of their companies"
  ON public.contractors FOR DELETE
  USING (
    company_id IN (
      SELECT company_id FROM public.company_users 
      WHERE user_id = auth.uid()
    )
  );

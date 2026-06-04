CREATE TABLE IF NOT EXISTS public.insurance_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  policy_number TEXT NOT NULL,
  policy_type TEXT NOT NULL CHECK (policy_type IN ('oc_auto','ac_auto','oc_firm','life','property','health','other')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expiring_soon','expired','cancelled')),
  insurer_name TEXT NOT NULL,
  insured_object TEXT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  premium_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  premium_frequency TEXT NOT NULL DEFAULT 'annual' CHECK (premium_frequency IN ('monthly','quarterly','annual','one_time')),
  next_payment_date DATE,
  next_payment_amount NUMERIC(10,2),
  agent_name TEXT,
  agent_phone TEXT,
  agent_email TEXT,
  document_url TEXT,
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','whatsapp','upload','ai')),
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_insurance_policies_company_id ON public.insurance_policies(company_id);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_end_date ON public.insurance_policies(end_date);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_next_payment_date ON public.insurance_policies(next_payment_date);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_status ON public.insurance_policies(status);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_policy_number ON public.insurance_policies(policy_number);

ALTER TABLE IF EXISTS public.insurance_policies ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on insurance_policies"
ON public.insurance_policies FOR ALL
TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "Users can view insurance_policies from their company"
ON public.insurance_policies FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT cu.company_id FROM public.company_users cu WHERE cu.user_id = auth.uid()
  )
);

CREATE POLICY "Users can manage insurance_policies for their company"
ON public.insurance_policies FOR ALL
TO authenticated
USING (
  company_id IN (
    SELECT cu.company_id FROM public.company_users cu
    WHERE cu.user_id = auth.uid()
    AND cu.role IN ('company_admin','accountant','accountant_admin','super_admin','invoicer')
  )
)
WITH CHECK (
  company_id IN (
    SELECT cu.company_id FROM public.company_users cu
    WHERE cu.user_id = auth.uid()
    AND cu.role IN ('company_admin','accountant','accountant_admin','super_admin','invoicer')
  )
);

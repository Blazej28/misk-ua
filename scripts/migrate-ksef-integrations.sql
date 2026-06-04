-- Migration: Create KSeF Integrations table
-- Date: 2026-05-26
-- Description: Table to store KSeF integration settings per company

-- ============================================================================
-- KSEF_INTEGRATIONS TABLE
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ksef_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  nip text NOT NULL,
  enabled boolean DEFAULT false,
  environment text DEFAULT 'test' CHECK (environment IN ('test', 'production')),
  auth_method text DEFAULT 'token' CHECK (auth_method IN ('token', 'certificate', 'accountant_authorization')),
  
  -- Encrypted credentials (never expose to frontend after save)
  encrypted_token text,
  encrypted_certificate_reference text,
  
  -- Scope
  can_receive_invoices boolean DEFAULT true,
  can_send_invoices boolean DEFAULT false,
  
  -- Connection status
  connection_status text DEFAULT 'not_connected' CHECK (connection_status IN ('not_connected', 'connected', 'auth_error', 'no_permission', 'test_mode')),
  last_verified_at timestamptz,
  last_sync_at timestamptz,
  last_error text,
  
  -- Timestamps
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  
  -- One integration per company
  UNIQUE(company_id)
);

-- Index for quick lookups
CREATE INDEX IF NOT EXISTS idx_ksef_integrations_company_id ON public.ksef_integrations(company_id);
CREATE INDEX IF NOT EXISTS idx_ksef_integrations_nip ON public.ksef_integrations(nip);

-- Enable RLS
ALTER TABLE public.ksef_integrations ENABLE ROW LEVEL SECURITY;

-- Service role has full access
CREATE POLICY "Service role full access on ksef_integrations"
ON public.ksef_integrations FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- Users can view their company's integration (but not encrypted fields - handled in API)
CREATE POLICY "Users can view their company ksef integration"
ON public.ksef_integrations FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT cu.company_id FROM public.company_users cu
    WHERE cu.user_id = auth.uid()
  )
);

-- Only accountants and admins can manage integrations
CREATE POLICY "Accountants can manage ksef integrations"
ON public.ksef_integrations FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = auth.uid()
    AND u.role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT cu.company_id FROM public.company_users cu
    WHERE cu.user_id = auth.uid()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = auth.uid()
    AND u.role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT cu.company_id FROM public.company_users cu
    WHERE cu.user_id = auth.uid()
  )
);

-- Updated_at trigger
CREATE OR REPLACE FUNCTION update_ksef_integrations_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_ksef_integrations_updated_at ON public.ksef_integrations;
CREATE TRIGGER trigger_ksef_integrations_updated_at
  BEFORE UPDATE ON public.ksef_integrations
  FOR EACH ROW
  EXECUTE FUNCTION update_ksef_integrations_updated_at();

-- ============================================================================
-- COMMENTS
-- ============================================================================
COMMENT ON TABLE public.ksef_integrations IS 'KSeF integration settings per company';
COMMENT ON COLUMN public.ksef_integrations.encrypted_token IS 'Encrypted KSeF API token - never expose to frontend after save';
COMMENT ON COLUMN public.ksef_integrations.encrypted_certificate_reference IS 'Encrypted reference to KSeF certificate - never expose to frontend';
COMMENT ON COLUMN public.ksef_integrations.connection_status IS 'Current connection status: not_connected, connected, auth_error, no_permission, test_mode';
COMMENT ON COLUMN public.ksef_integrations.environment IS 'KSeF environment: test or production';
COMMENT ON COLUMN public.ksef_integrations.auth_method IS 'Authentication method: token, certificate, or accountant_authorization';

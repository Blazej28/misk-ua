-- Create integration_requests table
-- Stores user requests for new integrations

CREATE TABLE IF NOT EXISTS public.integration_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  system_name TEXT NOT NULL,
  description TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  contact_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_analysis', 'planned', 'rejected', 'completed')),
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index on company_id for faster queries
CREATE INDEX IF NOT EXISTS idx_integration_requests_company_id 
ON public.integration_requests(company_id);

-- Create index on user_id for faster queries
CREATE INDEX IF NOT EXISTS idx_integration_requests_user_id 
ON public.integration_requests(user_id);

-- Create index on status for filtering
CREATE INDEX IF NOT EXISTS idx_integration_requests_status 
ON public.integration_requests(status);

-- Enable RLS on integration_requests
ALTER TABLE IF EXISTS public.integration_requests ENABLE ROW LEVEL SECURITY;

-- Service role full access
CREATE POLICY "Service role full access on integration_requests"
ON public.integration_requests FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- Users can view requests from their company
CREATE POLICY "Users can view integration requests from their company"
ON public.integration_requests FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users
    WHERE user_id::text = auth.uid()::text
  )
);

-- Users can create requests for their company
CREATE POLICY "Users can create integration requests for their company"
ON public.integration_requests FOR INSERT
TO authenticated
WITH CHECK (
  user_id::text = auth.uid()::text
  AND company_id IN (
    SELECT company_id FROM public.company_users
    WHERE user_id::text = auth.uid()::text
  )
);

-- Create integration_requests table
CREATE TABLE IF NOT EXISTS integration_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  system_name TEXT NOT NULL,
  description TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('low', 'medium', 'high')) DEFAULT 'medium',
  contact_email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('new', 'in_analysis', 'planned', 'rejected', 'completed')) DEFAULT 'new',
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_integration_requests_company_id ON integration_requests(company_id);
CREATE INDEX IF NOT EXISTS idx_integration_requests_user_id ON integration_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_integration_requests_status ON integration_requests(status);
CREATE INDEX IF NOT EXISTS idx_integration_requests_created_at ON integration_requests(created_at DESC);

-- Enable RLS (Row Level Security)
ALTER TABLE integration_requests ENABLE ROW LEVEL SECURITY;

-- RLS Policy: Users can view their own company's requests
CREATE POLICY "Users can view their company's integration requests"
  ON integration_requests FOR SELECT
  USING (
    company_id IN (
      SELECT company_id FROM company_users 
      WHERE user_id = auth.uid()
    )
  );

-- RLS Policy: Users can create requests for their company
CREATE POLICY "Users can create integration requests for their company"
  ON integration_requests FOR INSERT
  WITH CHECK (
    company_id IN (
      SELECT company_id FROM company_users 
      WHERE user_id = auth.uid()
    ) AND user_id = auth.uid()
  );

-- RLS Policy: Only admins can update/delete requests (user_role = 'admin')
CREATE POLICY "Only admins can update integration requests"
  ON integration_requests FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM users 
      WHERE id = auth.uid() AND user_role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM users 
      WHERE id = auth.uid() AND user_role = 'admin'
    )
  );

CREATE POLICY "Only admins can delete integration requests"
  ON integration_requests FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM users 
      WHERE id = auth.uid() AND user_role = 'admin'
    )
  );

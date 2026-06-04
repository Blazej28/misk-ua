-- Create ai_suggestions table for tracking AI-powered suggestions across all modules
-- Used for: invoices, documents, OCR, KSeF, month assignment, cost classification, AI responses, missing detection

CREATE TABLE IF NOT EXISTS public.ai_suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  user_id UUID,
  suggestion_type TEXT NOT NULL CHECK (suggestion_type IN (
    'invoice',
    'document',
    'ocr',
    'ksef',
    'month_assignment',
    'cost_classification',
    'ai_response',
    'missing_detection'
  )),
  module TEXT NOT NULL CHECK (module IN (
    'invoices',
    'documents',
    'ocr',
    'ksef',
    'accounting',
    'payments',
    'ai_center',
    'quality'
  )),
  description TEXT NOT NULL,
  source_id TEXT, -- ID of the source document/invoice/etc
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'applied')),
  metadata JSONB DEFAULT '{}',
  review_notes TEXT,
  reviewed_by UUID,
  reviewed_at TIMESTAMP WITH TIME ZONE,
  applied_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_company_id ON public.ai_suggestions(company_id);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_user_id ON public.ai_suggestions(user_id);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_status ON public.ai_suggestions(status);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_module ON public.ai_suggestions(module);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_type ON public.ai_suggestions(suggestion_type);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_created_at ON public.ai_suggestions(created_at);

-- Enable RLS
ALTER TABLE IF EXISTS public.ai_suggestions ENABLE ROW LEVEL SECURITY;

-- Service role full access
CREATE POLICY "Service role full access on ai_suggestions"
ON public.ai_suggestions FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- Users can view suggestions from their company
CREATE POLICY "Users can view ai_suggestions from their company"
ON public.ai_suggestions FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id::text FROM public.company_users
    WHERE user_id::text = auth.uid()::text
  )
);

-- Users can create suggestions for their company
CREATE POLICY "Users can create ai_suggestions for their company"
ON public.ai_suggestions FOR INSERT
TO authenticated
WITH CHECK (
  user_id::text = auth.uid()::text
  AND company_id IN (
    SELECT company_id::text FROM public.company_users
    WHERE user_id::text = auth.uid()::text
  )
);

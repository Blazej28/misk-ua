-- AI Learning Migration
-- Creates ai_response_templates table for storing learned response patterns

CREATE TABLE IF NOT EXISTS ai_response_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_key TEXT NOT NULL,
  company_id TEXT,
  template_text TEXT NOT NULL,
  source_interaction_id UUID,
  created_by_accountant_id TEXT,
  usage_count INTEGER DEFAULT 0,
  approved_count INTEGER DEFAULT 0,
  edited_count INTEGER DEFAULT 0,
  rejected_count INTEGER DEFAULT 0,
  client_confirmed_count INTEGER DEFAULT 0,
  client_questioned_count INTEGER DEFAULT 0,
  success_rate DECIMAL(5,2) DEFAULT 0,
  avg_confidence DECIMAL(5,2) DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  is_global BOOLEAN DEFAULT false,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for efficient queries
CREATE INDEX IF NOT EXISTS idx_ai_response_templates_intent_key ON ai_response_templates(intent_key);
CREATE INDEX IF NOT EXISTS idx_ai_response_templates_company_id ON ai_response_templates(company_id);
CREATE INDEX IF NOT EXISTS idx_ai_response_templates_success_rate ON ai_response_templates(success_rate DESC);
CREATE INDEX IF NOT EXISTS idx_ai_response_templates_active ON ai_response_templates(is_active);

-- Enable RLS
ALTER TABLE ai_response_templates ENABLE ROW LEVEL SECURITY;

-- RLS policies
CREATE POLICY "ai_response_templates_select" ON ai_response_templates FOR SELECT TO authenticated USING (true);
CREATE POLICY "ai_response_templates_all" ON ai_response_templates FOR ALL TO service_role USING (true);

-- Add comment
COMMENT ON TABLE ai_response_templates IS 'Stores learned AI response templates based on accountant feedback';

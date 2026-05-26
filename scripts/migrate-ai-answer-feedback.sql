-- Migration: AI Answer Feedback System
-- Description: Tables for tracking AI response quality and learning from corrections
-- Run this in Supabase SQL Editor

-- =====================================================
-- PART 1: AI Answer Feedback Table
-- =====================================================

CREATE TABLE IF NOT EXISTS ai_answer_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
  conversation_id TEXT,
  message_id UUID,
  ai_interaction_id UUID REFERENCES ai_interactions(id) ON DELETE SET NULL,

  original_customer_message TEXT,
  ai_answer TEXT NOT NULL,
  corrected_answer TEXT,

  feedback_type TEXT NOT NULL CHECK (
    feedback_type IN (
      'ok',
      'acceptable',
      'suggest_better',
      'wrong',
      'correction_sent'
    )
  ),

  quality_score INTEGER CHECK (quality_score >= 0 AND quality_score <= 100),

  should_learn BOOLEAN DEFAULT true,
  should_send_correction BOOLEAN DEFAULT false,
  correction_sent BOOLEAN DEFAULT false,
  correction_message_id UUID,

  intent_key TEXT,
  detected_intent TEXT,
  ai_confidence NUMERIC(5,2),

  accountant_id UUID REFERENCES users(id) ON DELETE SET NULL,
  feedback_note TEXT,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for ai_answer_feedback
CREATE INDEX IF NOT EXISTS idx_ai_answer_feedback_company_id ON ai_answer_feedback(company_id);
CREATE INDEX IF NOT EXISTS idx_ai_answer_feedback_intent_key ON ai_answer_feedback(intent_key);
CREATE INDEX IF NOT EXISTS idx_ai_answer_feedback_feedback_type ON ai_answer_feedback(feedback_type);
CREATE INDEX IF NOT EXISTS idx_ai_answer_feedback_message_id ON ai_answer_feedback(message_id);
CREATE INDEX IF NOT EXISTS idx_ai_answer_feedback_ai_interaction_id ON ai_answer_feedback(ai_interaction_id);
CREATE INDEX IF NOT EXISTS idx_ai_answer_feedback_conversation_id ON ai_answer_feedback(conversation_id);

-- RLS for ai_answer_feedback
ALTER TABLE ai_answer_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_answer_feedback_select" ON ai_answer_feedback;
CREATE POLICY "ai_answer_feedback_select" ON ai_answer_feedback
FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "ai_answer_feedback_insert" ON ai_answer_feedback;
CREATE POLICY "ai_answer_feedback_insert" ON ai_answer_feedback
FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "ai_answer_feedback_update" ON ai_answer_feedback;
CREATE POLICY "ai_answer_feedback_update" ON ai_answer_feedback
FOR UPDATE TO authenticated USING (true);

DROP POLICY IF EXISTS "ai_answer_feedback_service_all" ON ai_answer_feedback;
CREATE POLICY "ai_answer_feedback_service_all" ON ai_answer_feedback
FOR ALL TO service_role USING (true);

-- =====================================================
-- PART 2: AI Response Templates Table
-- =====================================================

CREATE TABLE IF NOT EXISTS ai_response_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_key TEXT NOT NULL,
  company_id UUID REFERENCES companies(id) ON DELETE SET NULL,

  template_text TEXT NOT NULL,

  source_feedback_id UUID REFERENCES ai_answer_feedback(id) ON DELETE SET NULL,
  source_interaction_id UUID REFERENCES ai_interactions(id) ON DELETE SET NULL,

  usage_count INTEGER DEFAULT 0,
  ok_count INTEGER DEFAULT 0,
  acceptable_count INTEGER DEFAULT 0,
  wrong_count INTEGER DEFAULT 0,
  correction_sent_count INTEGER DEFAULT 0,

  success_rate NUMERIC(5,2) DEFAULT 0,
  average_quality_score NUMERIC(5,2) DEFAULT 0,

  is_active BOOLEAN DEFAULT true,
  is_global BOOLEAN DEFAULT false,

  created_by_accountant_id UUID REFERENCES users(id) ON DELETE SET NULL,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for ai_response_templates
CREATE INDEX IF NOT EXISTS idx_ai_response_templates_intent_key ON ai_response_templates(intent_key);
CREATE INDEX IF NOT EXISTS idx_ai_response_templates_company_id ON ai_response_templates(company_id);
CREATE INDEX IF NOT EXISTS idx_ai_response_templates_success_rate ON ai_response_templates(success_rate DESC);
CREATE INDEX IF NOT EXISTS idx_ai_response_templates_is_active ON ai_response_templates(is_active);

-- RLS for ai_response_templates
ALTER TABLE ai_response_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_response_templates_select" ON ai_response_templates;
CREATE POLICY "ai_response_templates_select" ON ai_response_templates
FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "ai_response_templates_insert" ON ai_response_templates;
CREATE POLICY "ai_response_templates_insert" ON ai_response_templates
FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "ai_response_templates_update" ON ai_response_templates;
CREATE POLICY "ai_response_templates_update" ON ai_response_templates
FOR UPDATE TO authenticated USING (true);

DROP POLICY IF EXISTS "ai_response_templates_service_all" ON ai_response_templates;
CREATE POLICY "ai_response_templates_service_all" ON ai_response_templates
FOR ALL TO service_role USING (true);

-- =====================================================
-- PART 3: Add ai_feedback_id to whatsapp_messages
-- =====================================================

-- Add column to track which messages have been reviewed
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'whatsapp_messages' AND column_name = 'ai_feedback_id'
  ) THEN
    ALTER TABLE whatsapp_messages ADD COLUMN ai_feedback_id UUID REFERENCES ai_answer_feedback(id) ON DELETE SET NULL;
  END IF;
END $$;

-- =====================================================
-- PART 4: Update trigger for updated_at
-- =====================================================

CREATE OR REPLACE FUNCTION update_ai_feedback_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ai_answer_feedback_updated_at ON ai_answer_feedback;
CREATE TRIGGER ai_answer_feedback_updated_at
  BEFORE UPDATE ON ai_answer_feedback
  FOR EACH ROW
  EXECUTE FUNCTION update_ai_feedback_updated_at();

DROP TRIGGER IF EXISTS ai_response_templates_updated_at ON ai_response_templates;
CREATE TRIGGER ai_response_templates_updated_at
  BEFORE UPDATE ON ai_response_templates
  FOR EACH ROW
  EXECUTE FUNCTION update_ai_feedback_updated_at();

-- =====================================================
-- Verification query
-- =====================================================
SELECT 
  'ai_answer_feedback' as table_name,
  COUNT(*) as row_count
FROM ai_answer_feedback
UNION ALL
SELECT 
  'ai_response_templates' as table_name,
  COUNT(*) as row_count
FROM ai_response_templates;

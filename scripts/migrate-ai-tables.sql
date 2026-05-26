-- =====================================================
-- AI ANALYTICS TABLES MIGRATION
-- Run this script in Supabase SQL Editor
-- =====================================================

-- 1. AI Settings table (system-wide settings)
CREATE TABLE IF NOT EXISTS ai_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT UNIQUE NOT NULL,
  value TEXT NOT NULL,
  description TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by UUID REFERENCES users(id)
);

-- Insert default AI settings
INSERT INTO ai_settings (key, value, description) VALUES
  ('ai_auto_reply_confidence_threshold', '70', 'Minimalna pewność AI do automatycznej odpowiedzi (0-100)'),
  ('ai_max_response_time_ms', '5000', 'Maksymalny czas odpowiedzi AI w milisekundach'),
  ('ai_enable_auto_reply', 'true', 'Czy AI może odpowiadać automatycznie'),
  ('ai_default_intent', 'unknown_intent', 'Domyślna intencja gdy nie rozpoznano')
ON CONFLICT (key) DO NOTHING;

-- 2. AI Interactions table (main analytics table)
CREATE TABLE IF NOT EXISTS ai_interactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
  customer_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  accountant_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  conversation_id UUID,
  message_id UUID,
  
  -- Customer message
  customer_message TEXT NOT NULL,
  
  -- Intent detection
  detected_intent TEXT,
  confidence DECIMAL(5,2) DEFAULT 0,
  
  -- Responses
  ai_draft_answer TEXT,
  final_answer_sent TEXT,
  
  -- Source and status
  answer_source TEXT CHECK (answer_source IN ('ai_auto', 'accountant_approved', 'accountant_edited', 'accountant_manual')),
  status TEXT NOT NULL DEFAULT 'draft_generated' CHECK (status IN (
    'draft_generated', 'pending_accountant_approval', 'approved_by_accountant',
    'edited_by_accountant', 'rejected_by_accountant', 'auto_sent',
    'sent_to_client', 'client_confirmed', 'client_questioned', 'unresolved'
  )),
  
  -- Feedback
  accountant_feedback TEXT CHECK (accountant_feedback IN ('approved', 'edited', 'rejected', 'marked_wrong', 'marked_good')),
  accountant_feedback_note TEXT,
  client_feedback TEXT CHECK (client_feedback IN ('confirmed', 'questioned')),
  
  -- Response time
  response_time_ms INTEGER,
  
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for ai_interactions
CREATE INDEX IF NOT EXISTS idx_ai_interactions_company_id ON ai_interactions(company_id);
CREATE INDEX IF NOT EXISTS idx_ai_interactions_created_at ON ai_interactions(created_at);
CREATE INDEX IF NOT EXISTS idx_ai_interactions_status ON ai_interactions(status);
CREATE INDEX IF NOT EXISTS idx_ai_interactions_detected_intent ON ai_interactions(detected_intent);
CREATE INDEX IF NOT EXISTS idx_ai_interactions_confidence ON ai_interactions(confidence);

-- 3. AI Phrase Stats table (word/phrase frequency)
CREATE TABLE IF NOT EXISTS ai_phrase_stats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phrase TEXT NOT NULL,
  normalized_phrase TEXT NOT NULL,
  count INTEGER DEFAULT 1,
  company_count INTEGER DEFAULT 1,
  user_count INTEGER DEFAULT 1,
  related_intents JSONB DEFAULT '[]'::jsonb,
  trend TEXT DEFAULT 'stable' CHECK (trend IN ('rising', 'falling', 'stable')),
  last_used_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  
  UNIQUE(normalized_phrase)
);

-- Create indexes for ai_phrase_stats
CREATE INDEX IF NOT EXISTS idx_ai_phrase_stats_count ON ai_phrase_stats(count DESC);
CREATE INDEX IF NOT EXISTS idx_ai_phrase_stats_normalized ON ai_phrase_stats(normalized_phrase);

-- 4. AI Intent Patterns table (extended from faq_patterns)
CREATE TABLE IF NOT EXISTS ai_intent_patterns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_key TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  keywords JSONB DEFAULT '[]'::jsonb,
  example_phrases JSONB DEFAULT '[]'::jsonb,
  action_key TEXT,
  priority INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  
  -- Statistics
  usage_count INTEGER DEFAULT 0,
  avg_confidence DECIMAL(5,2) DEFAULT 0,
  success_rate DECIMAL(5,2) DEFAULT 0,
  wrong_classification_count INTEGER DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insert default AI intents
INSERT INTO ai_intent_patterns (intent_key, name, description, keywords, example_phrases, priority) VALUES
  ('tax_obligations_query', 'Zapytanie o zobowiązania podatkowe', 'Klient pyta o ogólne zobowiązania podatkowe', 
   '["podatek", "zobowiązania", "do zapłaty", "ile mam"]'::jsonb, 
   '["Ile mam do zapłaty?", "Jakie mam zobowiązania?", "Co muszę zapłacić?"]'::jsonb, 10),
  ('zus_amount_query', 'Zapytanie o ZUS', 'Klient pyta o składki ZUS', 
   '["ZUS", "składki", "społeczne", "zdrowotne"]'::jsonb, 
   '["Ile mam ZUS do zapłaty?", "Jaka składka ZUS?", "Kiedy płacę ZUS?"]'::jsonb, 10),
  ('vat_amount_query', 'Zapytanie o VAT', 'Klient pyta o VAT', 
   '["VAT", "podatek VAT"]'::jsonb, 
   '["Ile mam VAT?", "Jaki VAT do zapłaty?", "Kiedy VAT?"]'::jsonb, 10),
  ('pit_amount_query', 'Zapytanie o PIT', 'Klient pyta o PIT', 
   '["PIT", "podatek dochodowy"]'::jsonb, 
   '["Ile mam PIT?", "Jaki podatek dochodowy?"]'::jsonb, 10),
  ('document_upload', 'Przesłanie dokumentu', 'Klient przesyła dokument', 
   '["dokument", "faktura", "przesyłam", "wysyłam"]'::jsonb, 
   '["Przesyłam fakturę", "Wysyłam dokumenty", "Oto faktura"]'::jsonb, 5),
  ('missing_documents', 'Brakujące dokumenty', 'Klient pyta o brakujące dokumenty', 
   '["brakuje", "brakujące", "dokumenty", "co jeszcze"]'::jsonb, 
   '["Czego jeszcze brakuje?", "Czy wysłałem wszystkie dokumenty?", "Co jeszcze potrzebujecie?"]'::jsonb, 8),
  ('monthly_status_query', 'Status miesiąca', 'Klient pyta o status rozliczenia miesiąca', 
   '["status", "miesiąc", "rozliczenie", "gotowe"]'::jsonb, 
   '["Jaki jest status mojego rozliczenia?", "Czy miesiąc jest zamknięty?"]'::jsonb, 7),
  ('invoice_cost_question', 'Pytanie o koszty faktury', 'Klient pyta czy faktura może być kosztem', 
   '["koszt", "odliczyć", "faktura"]'::jsonb, 
   '["Czy ta faktura może być kosztem?", "Czy mogę to odliczyć?"]'::jsonb, 8),
  ('car_expense_question', 'Pytanie o koszty samochodu', 'Klient pyta o koszty związane z samochodem', 
   '["samochód", "auto", "paliwo", "serwis"]'::jsonb, 
   '["Czy paliwo jest kosztem?", "Jak rozliczyć samochód?"]'::jsonb, 7),
  ('leasing_cost_question', 'Pytanie o leasing', 'Klient pyta o rozliczenie leasingu', 
   '["leasing", "rata", "amortyzacja"]'::jsonb, 
   '["Dlaczego leasing tak mało obniża podatek?", "Jak rozliczyć leasing?"]'::jsonb, 7),
  ('payment_deadline', 'Termin płatności', 'Klient pyta o termin płatności', 
   '["termin", "kiedy", "zapłacić", "do kiedy"]'::jsonb, 
   '["Do kiedy muszę zapłacić?", "Jaki jest termin płatności?"]'::jsonb, 9),
  ('accountant_contact', 'Kontakt z księgową', 'Klient chce kontaktu z księgową', 
   '["księgowa", "porozmawiać", "kontakt", "zadzwonić"]'::jsonb, 
   '["Chcę porozmawiać z księgową", "Proszę o kontakt"]'::jsonb, 6),
  ('company_selection_required', 'Wymagany wybór firmy', 'System wymaga wyboru firmy', 
   '["firma", "którą firmę", "wybierz"]'::jsonb, 
   '[]'::jsonb, 1),
  ('unknown_intent', 'Nierozpoznana intencja', 'Nie udało się rozpoznać intencji', 
   '[]'::jsonb, 
   '[]'::jsonb, 0)
ON CONFLICT (intent_key) DO NOTHING;

-- 5. Create function to update ai_interactions.updated_at
CREATE OR REPLACE FUNCTION update_ai_interactions_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger for ai_interactions
DROP TRIGGER IF EXISTS ai_interactions_updated_at ON ai_interactions;
CREATE TRIGGER ai_interactions_updated_at
  BEFORE UPDATE ON ai_interactions
  FOR EACH ROW
  EXECUTE FUNCTION update_ai_interactions_updated_at();

-- 6. Create function to update ai_phrase_stats.updated_at  
CREATE OR REPLACE FUNCTION update_ai_phrase_stats_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger for ai_phrase_stats
DROP TRIGGER IF EXISTS ai_phrase_stats_updated_at ON ai_phrase_stats;
CREATE TRIGGER ai_phrase_stats_updated_at
  BEFORE UPDATE ON ai_phrase_stats
  FOR EACH ROW
  EXECUTE FUNCTION update_ai_phrase_stats_updated_at();

-- 7. Create function to update ai_intent_patterns.updated_at
CREATE OR REPLACE FUNCTION update_ai_intent_patterns_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger for ai_intent_patterns
DROP TRIGGER IF EXISTS ai_intent_patterns_updated_at ON ai_intent_patterns;
CREATE TRIGGER ai_intent_patterns_updated_at
  BEFORE UPDATE ON ai_intent_patterns
  FOR EACH ROW
  EXECUTE FUNCTION update_ai_intent_patterns_updated_at();

-- 8. Enable RLS on all AI tables
ALTER TABLE ai_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_phrase_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_intent_patterns ENABLE ROW LEVEL SECURITY;

-- 9. Create RLS policies (allow all for authenticated users, restrict in application layer)
-- ai_settings - only super_admin can modify
CREATE POLICY "ai_settings_select" ON ai_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "ai_settings_all" ON ai_settings FOR ALL TO service_role USING (true);

-- ai_interactions - viewable by authenticated users
CREATE POLICY "ai_interactions_select" ON ai_interactions FOR SELECT TO authenticated USING (true);
CREATE POLICY "ai_interactions_all" ON ai_interactions FOR ALL TO service_role USING (true);

-- ai_phrase_stats - viewable by authenticated users
CREATE POLICY "ai_phrase_stats_select" ON ai_phrase_stats FOR SELECT TO authenticated USING (true);
CREATE POLICY "ai_phrase_stats_all" ON ai_phrase_stats FOR ALL TO service_role USING (true);

-- ai_intent_patterns - viewable by authenticated users
CREATE POLICY "ai_intent_patterns_select" ON ai_intent_patterns FOR SELECT TO authenticated USING (true);
CREATE POLICY "ai_intent_patterns_all" ON ai_intent_patterns FOR ALL TO service_role USING (true);

-- =====================================================
-- VERIFICATION QUERIES (run after migration)
-- =====================================================
-- SELECT * FROM ai_settings;
-- SELECT * FROM ai_intent_patterns ORDER BY priority DESC;
-- SELECT COUNT(*) FROM ai_interactions;
-- SELECT COUNT(*) FROM ai_phrase_stats;

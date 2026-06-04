-- Migration: Enable RLS on all public tables - FIXED VERSION
-- This migration enables Row Level Security with type-safe casting
-- Only enables RLS, disables non-functional policies

-- ============================================================================
-- INTENT USAGE LOGS - HAS company_id
-- ============================================================================
ALTER TABLE IF EXISTS public.intent_usage_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on intent_usage_logs"
ON public.intent_usage_logs FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- NOTIFICATION HISTORY - HAS company_id
-- ============================================================================
ALTER TABLE IF EXISTS public.notification_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on notification_history"
ON public.notification_history FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- CLIENT NOTIFICATIONS - HAS user_id
-- ============================================================================
ALTER TABLE IF EXISTS public.client_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on client_notifications"
ON public.client_notifications FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view their own notifications"
ON public.client_notifications FOR SELECT
TO authenticated
USING (user_id::text = auth.uid()::text);

CREATE POLICY "Users can update their own notifications"
ON public.client_notifications FOR UPDATE
TO authenticated
USING (user_id::text = auth.uid()::text)
WITH CHECK (user_id::text = auth.uid()::text);

-- ============================================================================
-- AI DOCUMENT ANALYSIS
-- ============================================================================
ALTER TABLE IF EXISTS public.ai_document_analysis ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on ai_document_analysis"
ON public.ai_document_analysis FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- MESSAGE TEMPLATES
-- ============================================================================
ALTER TABLE IF EXISTS public.message_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on message_templates"
ON public.message_templates FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- CONVERSATIONS
-- ============================================================================
ALTER TABLE IF EXISTS public.conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on conversations"
ON public.conversations FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- ACCOUNTING PROFILES - HAS user_id
-- ============================================================================
ALTER TABLE IF EXISTS public.accounting_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on accounting_profiles"
ON public.accounting_profiles FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Accountants can manage their own profile"
ON public.accounting_profiles FOR ALL
TO authenticated
USING (user_id::text = auth.uid()::text)
WITH CHECK (user_id::text = auth.uid()::text);

-- ============================================================================
-- MONTHLY CHECKLISTS
-- ============================================================================
ALTER TABLE IF EXISTS public.monthly_checklists ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on monthly_checklists"
ON public.monthly_checklists FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- CHECKLIST ITEMS
-- ============================================================================
ALTER TABLE IF EXISTS public.checklist_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on checklist_items"
ON public.checklist_items FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- FAQ PATTERNS
-- ============================================================================
ALTER TABLE IF EXISTS public.faq_patterns ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on faq_patterns"
ON public.faq_patterns FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Authenticated users can view faq_patterns"
ON public.faq_patterns FOR SELECT
TO authenticated
USING (true);

-- ============================================================================
-- COMPANY PHONES
-- ============================================================================
ALTER TABLE IF EXISTS public.company_phones ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on company_phones"
ON public.company_phones FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- TAX OBLIGATIONS
-- ============================================================================
ALTER TABLE IF EXISTS public.tax_obligations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on tax_obligations"
ON public.tax_obligations FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- TAX OBLIGATIONS SUMMARY
-- ============================================================================
ALTER TABLE IF EXISTS public.tax_obligations_summary ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on tax_obligations_summary"
ON public.tax_obligations_summary FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- INTENT RESPONSES
-- ============================================================================
ALTER TABLE IF EXISTS public.intent_responses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on intent_responses"
ON public.intent_responses FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Authenticated users can read intent responses"
ON public.intent_responses FOR SELECT
TO authenticated
USING (true);

-- ============================================================================
-- INTENT PATTERNS
-- ============================================================================
ALTER TABLE IF EXISTS public.intent_patterns ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on intent_patterns"
ON public.intent_patterns FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Authenticated users can read intent patterns"
ON public.intent_patterns FOR SELECT
TO authenticated
USING (true);

-- ============================================================================
-- AI PHRASE STATS
-- ============================================================================
ALTER TABLE IF EXISTS public.ai_phrase_stats ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on ai_phrase_stats"
ON public.ai_phrase_stats FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- AI SETTINGS
-- ============================================================================
ALTER TABLE IF EXISTS public.ai_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on ai_settings"
ON public.ai_settings FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Authenticated users can read ai_settings"
ON public.ai_settings FOR SELECT
TO authenticated
USING (true);

-- ============================================================================
-- AI INTERACTIONS
-- ============================================================================
ALTER TABLE IF EXISTS public.ai_interactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on ai_interactions"
ON public.ai_interactions FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- ============================================================================
-- USERS TABLE - Basic RLS
-- ============================================================================
ALTER TABLE IF EXISTS public.users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on users"
ON public.users FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view their own profile"
ON public.users FOR SELECT
TO authenticated
USING (id::text = auth.uid()::text);

CREATE POLICY "Users can update their own profile"
ON public.users FOR UPDATE
TO authenticated
USING (id::text = auth.uid()::text)
WITH CHECK (id::text = auth.uid()::text);

-- ============================================================================
-- COMPANIES TABLE - Basic RLS
-- ============================================================================
ALTER TABLE IF EXISTS public.companies ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on companies"
ON public.companies FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view companies they belong to"
ON public.companies FOR SELECT
TO authenticated
USING (
  id IN (
    SELECT company_id FROM public.company_users
    WHERE user_id::text = auth.uid()::text
  )
);

-- ============================================================================
-- COMPANY USERS TABLE - Basic RLS
-- ============================================================================
ALTER TABLE IF EXISTS public.company_users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on company_users"
ON public.company_users FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view company users in their companies"
ON public.company_users FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users
    WHERE user_id::text = auth.uid()::text
  )
  OR user_id::text = auth.uid()::text
);

-- ============================================================================
-- VERIFICATION QUERY
-- ============================================================================
-- Run this query AFTER the migration to verify all tables have RLS enabled:
-- SELECT tablename, rowsecurity 
-- FROM pg_tables 
-- WHERE schemaname = 'public' 
-- AND tablename NOT LIKE '%_view'
-- ORDER BY tablename;

-- SUCCESS: If all tables show rowsecurity = true, migration is complete!

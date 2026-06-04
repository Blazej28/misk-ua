-- Migration: Enable RLS on all public tables
-- This migration enables Row Level Security and creates appropriate policies
-- for all tables that were flagged as missing RLS

-- ============================================================================
-- INTENT USAGE LOGS
-- ============================================================================
ALTER TABLE public.intent_usage_logs ENABLE ROW LEVEL SECURITY;

-- Service role can do everything
CREATE POLICY "Service role full access on intent_usage_logs"
ON public.intent_usage_logs FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- Authenticated users can read their own company's logs
CREATE POLICY "Users can view their company intent logs"
ON public.intent_usage_logs FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

-- ============================================================================
-- NOTIFICATION HISTORY
-- ============================================================================
ALTER TABLE public.notification_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on notification_history"
ON public.notification_history FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view their company notification history"
ON public.notification_history FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

-- ============================================================================
-- CLIENT NOTIFICATIONS
-- ============================================================================
ALTER TABLE public.client_notifications ENABLE ROW LEVEL SECURITY;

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
ALTER TABLE public.ai_document_analysis ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on ai_document_analysis"
ON public.ai_document_analysis FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view their company document analysis"
ON public.ai_document_analysis FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

-- ============================================================================
-- MESSAGE TEMPLATES
-- ============================================================================
ALTER TABLE public.message_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on message_templates"
ON public.message_templates FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- Templates can be global (null company_id) or company-specific
CREATE POLICY "Users can view global and their company templates"
ON public.message_templates FOR SELECT
TO authenticated
USING (
  company_id IS NULL 
  OR company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

-- Only accountants can manage templates
CREATE POLICY "Accountants can manage company templates"
ON public.message_templates FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id = auth.uid() 
    AND role IN ('accountant', 'admin')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id = auth.uid() 
    AND role IN ('accountant', 'admin')
  )
);

-- ============================================================================
-- CONVERSATIONS
-- ============================================================================
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on conversations"
ON public.conversations FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view their company conversations"
ON public.conversations FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

CREATE POLICY "Accountants can manage conversations"
ON public.conversations FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id = auth.uid() 
    AND role IN ('accountant', 'admin')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id = auth.uid() 
    AND role IN ('accountant', 'admin')
  )
);

-- ============================================================================
-- ACCOUNTING PROFILES
-- ============================================================================
ALTER TABLE public.accounting_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on accounting_profiles"
ON public.accounting_profiles FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- Users can view profiles of accountants assigned to their companies
CREATE POLICY "Users can view their accountant profiles"
ON public.accounting_profiles FOR SELECT
TO authenticated
USING (
  user_id::text IN (
    SELECT cu.user_id::text FROM public.company_users cu
    WHERE cu.company_id IN (
      SELECT company_id FROM public.company_users 
      WHERE user_id::text = auth.uid()::text
    )
    AND cu.role = 'accountant'
  )
  OR user_id::text = auth.uid()::text
);

-- Accountants can manage their own profile
CREATE POLICY "Accountants can manage their own profile"
ON public.accounting_profiles FOR ALL
TO authenticated
USING (user_id::text = auth.uid()::text)
WITH CHECK (user_id::text = auth.uid()::text);

-- ============================================================================
-- MONTHLY CHECKLISTS
-- ============================================================================
ALTER TABLE public.monthly_checklists ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on monthly_checklists"
ON public.monthly_checklists FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view their company checklists"
ON public.monthly_checklists FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

CREATE POLICY "Accountants can manage company checklists"
ON public.monthly_checklists FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

-- ============================================================================
-- CHECKLIST ITEMS
-- ============================================================================
ALTER TABLE public.checklist_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on checklist_items"
ON public.checklist_items FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view checklist items for their checklists"
ON public.checklist_items FOR SELECT
TO authenticated
USING (
  checklist_id IN (
    SELECT id FROM public.monthly_checklists
    WHERE company_id IN (
      SELECT company_id FROM public.company_users 
      WHERE user_id::text = auth.uid()::text
    )
  )
);

CREATE POLICY "Accountants can manage checklist items"
ON public.checklist_items FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role IN ('accountant', 'admin')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role IN ('accountant', 'admin')
  )
);

-- ============================================================================
-- FAQ PATTERNS
-- ============================================================================
ALTER TABLE public.faq_patterns ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on faq_patterns"
ON public.faq_patterns FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- FAQ patterns are readable by all authenticated users
CREATE POLICY "Authenticated users can view faq_patterns"
ON public.faq_patterns FOR SELECT
TO authenticated
USING (true);

-- Only admins/accountants can manage FAQ patterns
CREATE POLICY "Admins can manage faq_patterns"
ON public.faq_patterns FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role IN ('accountant', 'admin')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role IN ('accountant', 'admin')
  )
);

-- ============================================================================
-- COMPANY PHONES
-- ============================================================================
ALTER TABLE public.company_phones ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on company_phones"
ON public.company_phones FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view their company phones"
ON public.company_phones FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

CREATE POLICY "Accountants can manage company phones"
ON public.company_phones FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

-- ============================================================================
-- TAX OBLIGATIONS
-- ============================================================================
ALTER TABLE public.tax_obligations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on tax_obligations"
ON public.tax_obligations FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view their company tax obligations"
ON public.tax_obligations FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

CREATE POLICY "Accountants can manage tax obligations"
ON public.tax_obligations FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

-- ============================================================================
-- TAX OBLIGATIONS SUMMARY (view or materialized view - if table)
-- ============================================================================
ALTER TABLE IF EXISTS public.tax_obligations_summary ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on tax_obligations_summary"
ON public.tax_obligations_summary FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view their company tax summary"
ON public.tax_obligations_summary FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id::text = auth.uid()::text
  )
);

-- ============================================================================
-- INTENT RESPONSES
-- ============================================================================
ALTER TABLE IF EXISTS public.intent_responses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on intent_responses"
ON public.intent_responses FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- Intent responses are typically global config - authenticated users can read
CREATE POLICY "Authenticated users can read intent responses"
ON public.intent_responses FOR SELECT
TO authenticated
USING (true);

-- Only admins can modify intent responses
CREATE POLICY "Admins can manage intent responses"
ON public.intent_responses FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role = 'admin'
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role = 'admin'
  )
);

-- ============================================================================
-- INTENT PATTERNS
-- ============================================================================
ALTER TABLE IF EXISTS public.intent_patterns ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on intent_patterns"
ON public.intent_patterns FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- Intent patterns are typically global config - authenticated users can read
CREATE POLICY "Authenticated users can read intent patterns"
ON public.intent_patterns FOR SELECT
TO authenticated
USING (true);

-- Only admins can modify intent patterns
CREATE POLICY "Admins can manage intent patterns"
ON public.intent_patterns FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role = 'admin'
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id::text = auth.uid()::text
    AND role = 'admin'
  )
);

-- ============================================================================
-- VERIFY RLS IS ENABLED
-- ============================================================================
-- Run this query to verify all tables have RLS enabled:
-- SELECT tablename, rowsecurity 
-- FROM pg_tables 
-- WHERE schemaname = 'public' 
-- ORDER BY tablename;


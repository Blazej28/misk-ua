-- NIMDA 2.0 Finance Module - Database Schema
-- Phase 1: Create tables for revenue tracking, external integrations, and financial metrics

-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================
-- Table: external_integrations
-- ============================================
-- Store API credentials and sync status for external services
CREATE TABLE IF NOT EXISTS external_integrations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google_ads', 'meta_ads', 'linkedin_ads', 'tiktok_ads', 'manual')),
  access_token TEXT, -- Encrypted in production
  refresh_token TEXT, -- Encrypted in production
  token_expires_at TIMESTAMPTZ,
  account_id TEXT, -- Provider-specific account ID
  account_name TEXT,
  
  -- Sync metadata
  last_synced_at TIMESTAMPTZ,
  sync_status TEXT CHECK (sync_status IN ('idle', 'syncing', 'success', 'error')) DEFAULT 'idle',
  sync_error_message TEXT,
  next_sync_at TIMESTAMPTZ,
  
  -- Config
  is_active BOOLEAN DEFAULT TRUE,
  sync_frequency_hours INT DEFAULT 24,
  
  -- Timestamps
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  
  -- Audit
  created_by UUID REFERENCES users(id),
  updated_by UUID REFERENCES users(id),
  
  UNIQUE(company_id, provider, account_id)
);

CREATE INDEX idx_external_integrations_company_id ON external_integrations(company_id);
CREATE INDEX idx_external_integrations_provider ON external_integrations(provider);
CREATE INDEX idx_external_integrations_last_synced ON external_integrations(last_synced_at);

-- ============================================
-- Table: revenue_sources
-- ============================================
-- Track revenue from different sources (ads, invoices, etc)
CREATE TABLE IF NOT EXISTS revenue_sources (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  external_integration_id UUID REFERENCES external_integrations(id) ON DELETE SET NULL,
  
  -- Source details
  source_type TEXT NOT NULL CHECK (source_type IN ('ads', 'invoices', 'manual', 'other')),
  source_name TEXT NOT NULL, -- e.g., "Google Ads", "Customer ABC", "Manual Entry"
  
  -- Financial data
  amount DECIMAL(15, 2) NOT NULL CHECK (amount >= 0),
  currency TEXT DEFAULT 'PLN',
  
  -- Attribution
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL, -- Link to customer if applicable
  invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL, -- Link to invoice if from invoices
  
  -- Time period
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  recorded_date DATE NOT NULL,
  
  -- Metadata
  description TEXT,
  external_source_id TEXT, -- For tracking back to external system
  is_verified BOOLEAN DEFAULT FALSE,
  
  -- Audit
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID REFERENCES users(id),
  
  CHECK (period_start <= period_end),
  CHECK (recorded_date >= period_start AND recorded_date <= period_end)
);

CREATE INDEX idx_revenue_sources_company_id ON revenue_sources(company_id);
CREATE INDEX idx_revenue_sources_customer_id ON revenue_sources(customer_id);
CREATE INDEX idx_revenue_sources_period ON revenue_sources(period_start, period_end);
CREATE INDEX idx_revenue_sources_source_type ON revenue_sources(source_type);

-- ============================================
-- Table: expense_sources
-- ============================================
-- Track expenses (ad spend, operational costs, etc)
CREATE TABLE IF NOT EXISTS expense_sources (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  external_integration_id UUID REFERENCES external_integrations(id) ON DELETE SET NULL,
  
  -- Expense details
  expense_type TEXT NOT NULL CHECK (expense_type IN ('ads', 'salary', 'operational', 'tax', 'other')),
  expense_name TEXT NOT NULL, -- e.g., "Google Ads spend", "Employee salary", "Office rent"
  
  -- Financial data
  amount DECIMAL(15, 2) NOT NULL CHECK (amount >= 0),
  currency TEXT DEFAULT 'PLN',
  
  -- Time period
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  recorded_date DATE NOT NULL,
  
  -- Metadata
  description TEXT,
  external_expense_id TEXT, -- For tracking back to external system
  is_verified BOOLEAN DEFAULT FALSE,
  
  -- Audit
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID REFERENCES users(id),
  
  CHECK (period_start <= period_end),
  CHECK (recorded_date >= period_start AND recorded_date <= period_end)
);

CREATE INDEX idx_expense_sources_company_id ON expense_sources(company_id);
CREATE INDEX idx_expense_sources_period ON expense_sources(period_start, period_end);
CREATE INDEX idx_expense_sources_type ON expense_sources(expense_type);

-- ============================================
-- Table: financial_metrics_snapshot
-- ============================================
-- Store calculated financial metrics (for fast retrieval and historical tracking)
CREATE TABLE IF NOT EXISTS financial_metrics_snapshot (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  
  -- Period
  period_month DATE NOT NULL, -- First day of month
  
  -- Revenue metrics
  total_revenue DECIMAL(15, 2) DEFAULT 0,
  revenue_from_ads DECIMAL(15, 2) DEFAULT 0,
  revenue_from_invoices DECIMAL(15, 2) DEFAULT 0,
  revenue_from_other DECIMAL(15, 2) DEFAULT 0,
  
  -- Expense metrics
  total_expenses DECIMAL(15, 2) DEFAULT 0,
  ad_spend DECIMAL(15, 2) DEFAULT 0,
  salary_expenses DECIMAL(15, 2) DEFAULT 0,
  operational_expenses DECIMAL(15, 2) DEFAULT 0,
  other_expenses DECIMAL(15, 2) DEFAULT 0,
  
  -- Profitability
  net_profit DECIMAL(15, 2) DEFAULT 0, -- total_revenue - total_expenses
  profit_margin DECIMAL(5, 2) DEFAULT 0, -- (net_profit / total_revenue) * 100
  
  -- ROI calculations
  ad_roi DECIMAL(5, 2) DEFAULT 0, -- (revenue_from_ads - ad_spend) / ad_spend * 100
  
  -- Top customer profitability
  top_customer_id UUID REFERENCES customers(id),
  top_customer_revenue DECIMAL(15, 2),
  top_customer_profit DECIMAL(15, 2),
  
  -- Metadata
  calculated_at TIMESTAMPTZ DEFAULT NOW(),
  is_final BOOLEAN DEFAULT FALSE, -- TRUE when period is locked
  
  -- Audit
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  
  UNIQUE(company_id, period_month)
);

CREATE INDEX idx_financial_metrics_company_id ON financial_metrics_snapshot(company_id);
CREATE INDEX idx_financial_metrics_period ON financial_metrics_snapshot(period_month);

-- ============================================
-- Table: customer_profitability
-- ============================================
-- Track profitability per customer
CREATE TABLE IF NOT EXISTS customer_profitability (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  
  -- Period
  period_month DATE NOT NULL, -- First day of month
  
  -- Revenue
  total_revenue DECIMAL(15, 2) DEFAULT 0,
  
  -- Costs
  customer_acquisition_cost DECIMAL(15, 2) DEFAULT 0,
  ad_spend DECIMAL(15, 2) DEFAULT 0,
  service_cost DECIMAL(15, 2) DEFAULT 0,
  total_cost DECIMAL(15, 2) DEFAULT 0,
  
  -- Profitability
  gross_profit DECIMAL(15, 2) DEFAULT 0,
  profit_margin DECIMAL(5, 2) DEFAULT 0,
  lifetime_value DECIMAL(15, 2) DEFAULT 0,
  
  -- Status
  status TEXT CHECK (status IN ('active', 'at_risk', 'high_value', 'unprofitable')) DEFAULT 'active',
  
  -- Metadata
  calculated_at TIMESTAMPTZ DEFAULT NOW(),
  
  -- Audit
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  
  UNIQUE(company_id, customer_id, period_month)
);

CREATE INDEX idx_customer_profitability_company_id ON customer_profitability(company_id);
CREATE INDEX idx_customer_profitability_customer_id ON customer_profitability(customer_id);
CREATE INDEX idx_customer_profitability_status ON customer_profitability(status);

-- ============================================
-- Extend existing tables with financial fields
-- ============================================

-- Add columns to customers table (if not exist)
ALTER TABLE IF EXISTS customers
ADD COLUMN IF NOT EXISTS total_revenue DECIMAL(15, 2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS total_cost DECIMAL(15, 2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS profit_margin DECIMAL(5, 2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS lifetime_value DECIMAL(15, 2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS acquisition_channel TEXT,
ADD COLUMN IF NOT EXISTS last_invoice_date DATE;

-- Add columns to invoices table (if not exist)
ALTER TABLE IF EXISTS invoices
ADD COLUMN IF NOT EXISTS total_gross DECIMAL(15, 2),
ADD COLUMN IF NOT EXISTS total_net DECIMAL(15, 2),
ADD COLUMN IF NOT EXISTS margin DECIMAL(5, 2),
ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES customers(id);

-- ============================================
-- Enable RLS (Row Level Security)
-- ============================================

ALTER TABLE external_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE revenue_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_metrics_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_profitability ENABLE ROW LEVEL SECURITY;

-- ============================================
-- Create updated_at trigger function
-- ============================================

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply updated_at trigger to new tables
CREATE TRIGGER update_external_integrations_updated_at
BEFORE UPDATE ON external_integrations
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_financial_metrics_snapshot_updated_at
BEFORE UPDATE ON financial_metrics_snapshot
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_customer_profitability_updated_at
BEFORE UPDATE ON customer_profitability
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- Create seed data for testing
-- ============================================

-- This would be populated with test data in development
-- Example external integration (would be encrypted in production):
-- INSERT INTO external_integrations (company_id, provider, account_name, account_id, is_active)
-- VALUES (
--   (SELECT id FROM companies LIMIT 1),
--   'google_ads',
--   'Test Google Ads',
--   'test-account-123',
--   TRUE
-- );

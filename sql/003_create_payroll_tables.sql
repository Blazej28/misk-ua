-- ==================== PAYROLL TABLES ====================

-- Payroll List (Główny dokument payroll)
CREATE TABLE payroll_lists (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name varchar NOT NULL,
  pay_period_start date NOT NULL,
  pay_period_end date NOT NULL,
  payment_date date NOT NULL,
  status varchar NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'calculated', 'ai_reviewed', 'sent_to_client', 'client_approved', 'approved_by_accountant', 'paid', 'booked', 'archived')),
  total_gross numeric NOT NULL DEFAULT 0,
  total_net numeric NOT NULL DEFAULT 0,
  total_company_contributions numeric NOT NULL DEFAULT 0,
  notes text,
  created_by uuid,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

-- Payroll Entry (Poszczególny wpis dla pracownika)
CREATE TABLE payroll_entries (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  payroll_list_id uuid NOT NULL REFERENCES payroll_lists(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  contract_id uuid REFERENCES employment_contracts(id),
  contract_type varchar NOT NULL CHECK (contract_type IN ('employment_contract', 'civil_law', 'task_order', 'b2b')),
  civil_law_type varchar CHECK (civil_law_type IN ('full_zus', 'healthcare_only', 'no_contributions', 'student', 'pensioner', 'self_employed', 'foreign')),
  
  -- Gross salary
  gross_salary numeric NOT NULL,
  bonuses numeric DEFAULT 0,
  other_earnings numeric DEFAULT 0,
  
  -- ZUS calculations (employer + employee)
  zus_employee numeric DEFAULT 0,
  zus_employer numeric DEFAULT 0,
  zus_ppk numeric DEFAULT 0,
  
  -- PIT
  pit_tax numeric DEFAULT 0,
  pit_tax_advanced numeric DEFAULT 0,
  
  -- PFRON
  pfron_contribution numeric DEFAULT 0,
  
  -- Deductions
  health_insurance numeric DEFAULT 0,
  social_security numeric DEFAULT 0,
  other_deductions numeric DEFAULT 0,
  
  -- Net salary
  net_salary numeric NOT NULL,
  
  -- Costs (for task_order)
  costs_amount numeric DEFAULT 0,
  
  status varchar DEFAULT 'draft' CHECK (status IN ('draft', 'calculated', 'approved', 'paid', 'rejected')),
  notes text,
  created_by uuid,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

-- ZUS Declaration (RCA, RZA, RSA, DRA)
CREATE TABLE zus_declarations (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  payroll_list_id uuid REFERENCES payroll_lists(id),
  declaration_type varchar NOT NULL CHECK (declaration_type IN ('rca', 'rza', 'rsa', 'dra')),
  status varchar DEFAULT 'draft',
  period_year integer NOT NULL,
  period_month integer NOT NULL CHECK (period_month >= 1 AND period_month <= 12),
  total_employees integer DEFAULT 0,
  total_contributions numeric DEFAULT 0,
  document_url text,
  notes text,
  created_by uuid,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

-- PIT Declaration (PIT-4R, PIT-11, PIT-8AR)
CREATE TABLE pit_declarations (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  payroll_list_id uuid REFERENCES payroll_lists(id),
  declaration_type varchar NOT NULL CHECK (declaration_type IN ('pit_4r', 'pit_11', 'pit_8ar')),
  status varchar DEFAULT 'draft',
  tax_year integer NOT NULL,
  employee_id uuid REFERENCES employees(id),
  gross_income numeric DEFAULT 0,
  tax_withheld numeric DEFAULT 0,
  document_url text,
  notes text,
  created_by uuid,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

-- PPK Declaration
CREATE TABLE ppk_declarations (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  payroll_list_id uuid REFERENCES payroll_lists(id),
  status varchar DEFAULT 'draft',
  period_year integer NOT NULL,
  period_month integer NOT NULL,
  total_contributions numeric DEFAULT 0,
  document_url text,
  notes text,
  created_by uuid,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

-- PFRON Declaration
CREATE TABLE pfron_declarations (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  payroll_list_id uuid REFERENCES payroll_lists(id),
  status varchar DEFAULT 'draft',
  period_year integer NOT NULL,
  period_month integer NOT NULL,
  total_contribution numeric DEFAULT 0,
  document_url text,
  notes text,
  created_by uuid,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

-- Payroll Settings (tax rates, thresholds for given year)
CREATE TABLE payroll_settings (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year integer NOT NULL,
  
  -- ZUS rates (percentages)
  zus_pension_employee numeric DEFAULT 9.76,
  zus_pension_employer numeric DEFAULT 9.76,
  zus_disability_employee numeric DEFAULT 1.5,
  zus_disability_employer numeric DEFAULT 6.68,
  zus_sickness_employee numeric DEFAULT 2.45,
  zus_unemployment_employee numeric DEFAULT 2.45,
  zus_unemployment_employer numeric DEFAULT 6.2,
  zus_accident_employer numeric DEFAULT 0.67,
  
  -- PPK rates
  ppk_employee_rate numeric DEFAULT 2,
  ppk_employer_rate numeric DEFAULT 1.5,
  
  -- PIT thresholds
  pit_annual_threshold numeric DEFAULT 85528,
  pit_basic_rate numeric DEFAULT 17,
  pit_high_rate numeric DEFAULT 32,
  
  -- PFRON threshold
  pfron_threshold numeric DEFAULT 8788,
  
  notes text,
  created_by uuid,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now(),
  
  UNIQUE(company_id, year)
);

-- AI Validation Log
CREATE TABLE payroll_ai_validations (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  payroll_entry_id uuid REFERENCES payroll_entries(id),
  payroll_list_id uuid REFERENCES payroll_lists(id),
  
  validation_type varchar NOT NULL CHECK (validation_type IN ('salary_increase', 'unexpected_deduction', 'missing_contributions', 'incomplete_data', 'contract_mismatch', 'calculation_error', 'duplicate_entry', 'threshold_exceeded')),
  severity varchar NOT NULL CHECK (severity IN ('info', 'warning', 'error')),
  message text NOT NULL,
  suggested_action text,
  is_resolved boolean DEFAULT false,
  resolved_at timestamp,
  resolved_by uuid,
  
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

-- Audit Log (immutable payroll changes)
CREATE TABLE payroll_audit_log (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  payroll_entry_id uuid REFERENCES payroll_entries(id),
  payroll_list_id uuid REFERENCES payroll_lists(id),
  
  action varchar NOT NULL CHECK (action IN ('created', 'modified', 'deleted', 'status_changed', 'approved', 'paid')),
  entity_type varchar NOT NULL,
  changes jsonb,
  
  changed_by uuid,
  changed_at timestamp DEFAULT now(),
  ip_address varchar,
  user_agent text
);

-- Payroll Approval Workflow
CREATE TABLE payroll_approvals (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  payroll_list_id uuid NOT NULL REFERENCES payroll_lists(id) ON DELETE CASCADE,
  
  role varchar NOT NULL CHECK (role IN ('payroll_creator', 'payroll_reviewer', 'accountant', 'company_owner')),
  user_id uuid,
  
  status varchar DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  feedback text,
  approved_at timestamp,
  
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

-- Create indexes
CREATE INDEX idx_payroll_lists_company ON payroll_lists(company_id);
CREATE INDEX idx_payroll_lists_period ON payroll_lists(pay_period_start, pay_period_end);
CREATE INDEX idx_payroll_lists_status ON payroll_lists(status);

CREATE INDEX idx_payroll_entries_company ON payroll_entries(company_id);
CREATE INDEX idx_payroll_entries_list ON payroll_entries(payroll_list_id);
CREATE INDEX idx_payroll_entries_employee ON payroll_entries(employee_id);
CREATE INDEX idx_payroll_entries_status ON payroll_entries(status);

CREATE INDEX idx_zus_declarations_company ON zus_declarations(company_id);
CREATE INDEX idx_zus_declarations_period ON zus_declarations(period_year, period_month);

CREATE INDEX idx_pit_declarations_company ON pit_declarations(company_id);
CREATE INDEX idx_pit_declarations_year ON pit_declarations(tax_year);

CREATE INDEX idx_payroll_ai_validations_company ON payroll_ai_validations(company_id);
CREATE INDEX idx_payroll_ai_validations_severity ON payroll_ai_validations(severity);

CREATE INDEX idx_payroll_audit_log_company ON payroll_audit_log(company_id);
CREATE INDEX idx_payroll_audit_log_date ON payroll_audit_log(changed_at);

CREATE INDEX idx_payroll_approvals_list ON payroll_approvals(payroll_list_id);
CREATE INDEX idx_payroll_approvals_status ON payroll_approvals(status);


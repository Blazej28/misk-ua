-- 020: Brakujące tabele modułów Dokumenty, Polisy i Kadry/Płace
-- Audyt STAB-03: kod korzysta z tych tabel, a w bazie produkcyjnej ich nie było (błąd PGRST205,
-- np. „Could not find the table 'public.insurance_policies'”). Moduły w menu nie działały.
--
-- Zasady:
--  * tylko CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS: nic istniejącego nie jest zmieniane,
--  * kolumny jak w lib/types.ts (Document, InsurancePolicy, Employee, … PitDeclaration) i w trasach API,
--  * company_id TEXT → companies(id) z ON DELETE CASCADE (firmy usuwamy miękko, więc kaskada nie zadziała przypadkiem),
--  * RLS włączone bez polityk: dostęp tylko przez API (klucz service_role), które sprawdza firmę i uprawnienie „hr”.
--    Role anon/authenticated nie mają praw (skrypt 017 i domyślne uprawnienia).
-- Wycofanie: scripts/020-dokumenty-polisy-kadry-ROLLBACK.sql

BEGIN;

-- ==================== DOKUMENTY ====================
CREATE TABLE IF NOT EXISTS public.documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL DEFAULT 'other',
  status TEXT NOT NULL DEFAULT 'received',
  file_name TEXT NOT NULL,
  original_file_name TEXT,
  description TEXT,
  file_path TEXT,
  file_url TEXT,
  mime_type TEXT,
  file_size BIGINT,
  source TEXT DEFAULT 'upload',
  category TEXT,
  month TEXT,
  related_invoice_id TEXT,
  ai_invoice_number TEXT,
  ai_issue_date DATE,
  ai_sale_date DATE,
  ai_contractor_nip TEXT,
  ai_contractor_name TEXT,
  ai_net_amount NUMERIC(14,2),
  ai_vat_amount NUMERIC(14,2),
  ai_gross_amount NUMERIC(14,2),
  ai_currency TEXT,
  ai_category TEXT,
  ai_confidence NUMERIC(5,2),
  uploaded_by TEXT,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  is_test_data BOOLEAN NOT NULL DEFAULT false,
  test_batch_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_documents_company_month ON public.documents(company_id, month);
CREATE INDEX IF NOT EXISTS idx_documents_company_created ON public.documents(company_id, created_at DESC);

-- ==================== POLISY ====================
CREATE TABLE IF NOT EXISTS public.insurance_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  policy_number TEXT NOT NULL,
  policy_type TEXT NOT NULL CHECK (policy_type IN ('oc_auto','ac_auto','oc_firm','life','property','health','other')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expiring_soon','expired','cancelled')),
  insurer_name TEXT NOT NULL,
  insured_object TEXT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  premium_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  premium_frequency TEXT NOT NULL DEFAULT 'annual' CHECK (premium_frequency IN ('monthly','quarterly','annual','one_time')),
  next_payment_date DATE,
  next_payment_amount NUMERIC(10,2),
  agent_name TEXT,
  agent_phone TEXT,
  agent_email TEXT,
  document_url TEXT,
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','whatsapp','upload','ai')),
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_company_id ON public.insurance_policies(company_id);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_end_date ON public.insurance_policies(end_date);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_next_payment_date ON public.insurance_policies(next_payment_date);

-- ==================== KADRY ====================
CREATE TABLE IF NOT EXISTS public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  pesel TEXT,
  position TEXT,
  department TEXT,
  hire_date DATE,
  birth_date DATE,
  street_address TEXT,
  city TEXT,
  postal_code TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','on_leave','terminated','suspended')),
  contract_type TEXT NOT NULL DEFAULT 'employment_contract' CHECK (contract_type IN ('employment_contract','civil_law','other')),
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_employees_company ON public.employees(company_id, last_name);

CREATE TABLE IF NOT EXISTS public.employment_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  contract_number TEXT,
  contract_type TEXT NOT NULL DEFAULT 'employment_contract' CHECK (contract_type IN ('employment_contract','civil_law','task_order','other')),
  start_date DATE NOT NULL,
  end_date DATE,
  is_permanent BOOLEAN NOT NULL DEFAULT false,
  salary_gross NUMERIC(12,2) NOT NULL DEFAULT 0,
  salary_currency TEXT NOT NULL DEFAULT 'PLN',
  salary_type TEXT NOT NULL DEFAULT 'monthly' CHECK (salary_type IN ('monthly','hourly','project-based')),
  hours_per_week NUMERIC(5,2) NOT NULL DEFAULT 40,
  work_location TEXT,
  document_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  termination_date DATE,
  termination_reason TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_employment_contracts_company ON public.employment_contracts(company_id, start_date DESC);
CREATE INDEX IF NOT EXISTS idx_employment_contracts_employee ON public.employment_contracts(employee_id);

CREATE TABLE IF NOT EXISTS public.absences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  days_count NUMERIC(5,1) NOT NULL DEFAULT 0,
  absence_type TEXT NOT NULL DEFAULT 'vacation' CHECK (absence_type IN ('vacation','sick_leave','unpaid','parental','sabbatical','other')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  reason TEXT,
  notes TEXT,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_absences_company ON public.absences(company_id, start_date DESC);
CREATE INDEX IF NOT EXISTS idx_absences_employee ON public.absences(employee_id);

CREATE TABLE IF NOT EXISTS public.timesheets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  hours_worked NUMERIC(5,2) NOT NULL DEFAULT 0,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  work_type TEXT NOT NULL DEFAULT 'normal' CHECK (work_type IN ('normal','overtime','night','weekend','holiday')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected')),
  notes TEXT,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_timesheets_company ON public.timesheets(company_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_timesheets_employee ON public.timesheets(employee_id);

CREATE TABLE IF NOT EXISTS public.hr_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  document_type TEXT NOT NULL DEFAULT 'other',
  document_name TEXT NOT NULL,
  document_url TEXT,
  upload_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  expiry_date DATE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived','expired')),
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hr_documents_company ON public.hr_documents(company_id, upload_date DESC);
CREATE INDEX IF NOT EXISTS idx_hr_documents_employee ON public.hr_documents(employee_id);

CREATE TABLE IF NOT EXISTS public.hr_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  alert_type TEXT NOT NULL DEFAULT 'other' CHECK (alert_type IN ('contract_ending','license_expiring','medical_exam_due','training_due','other')),
  title TEXT NOT NULL,
  description TEXT,
  employee_id UUID REFERENCES public.employees(id) ON DELETE CASCADE,
  contract_id UUID REFERENCES public.employment_contracts(id) ON DELETE CASCADE,
  alert_date DATE NOT NULL DEFAULT current_date,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','dismissed')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','critical')),
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hr_alerts_company ON public.hr_alerts(company_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_hr_alerts_employee ON public.hr_alerts(employee_id);
CREATE INDEX IF NOT EXISTS idx_hr_alerts_contract ON public.hr_alerts(contract_id);

-- ==================== PŁACE ====================
CREATE TABLE IF NOT EXISTS public.payroll_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  pay_period_start DATE NOT NULL,
  pay_period_end DATE NOT NULL,
  payment_date DATE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','calculated','ai_reviewed','sent_to_client','client_approved','approved_by_accountant','paid','booked','archived')),
  total_gross NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_net NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_company_contributions NUMERIC(14,2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payroll_lists_company ON public.payroll_lists(company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.payroll_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  payroll_list_id UUID NOT NULL REFERENCES public.payroll_lists(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  contract_id UUID REFERENCES public.employment_contracts(id) ON DELETE SET NULL,
  contract_type TEXT NOT NULL DEFAULT 'employment_contract' CHECK (contract_type IN ('employment_contract','civil_law','task_order','b2b')),
  civil_law_type TEXT CHECK (civil_law_type IS NULL OR civil_law_type IN ('full_zus','healthcare_only','no_contributions','student','pensioner','self_employed','foreign')),
  gross_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
  bonuses NUMERIC(12,2) NOT NULL DEFAULT 0,
  other_earnings NUMERIC(12,2) NOT NULL DEFAULT 0,
  zus_employee NUMERIC(12,2) NOT NULL DEFAULT 0,
  zus_employer NUMERIC(12,2) NOT NULL DEFAULT 0,
  zus_ppk NUMERIC(12,2) NOT NULL DEFAULT 0,
  pit_tax NUMERIC(12,2) NOT NULL DEFAULT 0,
  pit_tax_advanced NUMERIC(12,2) NOT NULL DEFAULT 0,
  pfron_contribution NUMERIC(12,2) NOT NULL DEFAULT 0,
  health_insurance NUMERIC(12,2) NOT NULL DEFAULT 0,
  social_security NUMERIC(12,2) NOT NULL DEFAULT 0,
  other_deductions NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
  costs_amount NUMERIC(12,2),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','calculated','approved','paid','rejected')),
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payroll_entries_list ON public.payroll_entries(payroll_list_id);
CREATE INDEX IF NOT EXISTS idx_payroll_entries_employee ON public.payroll_entries(employee_id);
CREATE INDEX IF NOT EXISTS idx_payroll_entries_company ON public.payroll_entries(company_id);
CREATE INDEX IF NOT EXISTS idx_payroll_entries_contract ON public.payroll_entries(contract_id);

CREATE TABLE IF NOT EXISTS public.payroll_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  payroll_list_id UUID REFERENCES public.payroll_lists(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  changes JSONB,
  changed_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payroll_audit_log_list ON public.payroll_audit_log(payroll_list_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payroll_audit_log_company ON public.payroll_audit_log(company_id);

CREATE TABLE IF NOT EXISTS public.payroll_ai_validations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  payroll_list_id UUID REFERENCES public.payroll_lists(id) ON DELETE CASCADE,
  validation_type TEXT,
  severity TEXT,
  message TEXT,
  suggested_action TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payroll_ai_validations_list ON public.payroll_ai_validations(payroll_list_id);
CREATE INDEX IF NOT EXISTS idx_payroll_ai_validations_company ON public.payroll_ai_validations(company_id);

CREATE TABLE IF NOT EXISTS public.zus_declarations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  payroll_list_id UUID REFERENCES public.payroll_lists(id) ON DELETE SET NULL,
  declaration_type TEXT NOT NULL CHECK (declaration_type IN ('rca','rza','rsa','dra')),
  status TEXT NOT NULL DEFAULT 'draft',
  period_year INTEGER NOT NULL,
  period_month INTEGER NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  total_employees INTEGER NOT NULL DEFAULT 0,
  total_contributions NUMERIC(14,2) NOT NULL DEFAULT 0,
  document_url TEXT,
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_zus_declarations_company ON public.zus_declarations(company_id, period_year, period_month);
CREATE INDEX IF NOT EXISTS idx_zus_declarations_list ON public.zus_declarations(payroll_list_id);

CREATE TABLE IF NOT EXISTS public.pit_declarations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  payroll_list_id UUID REFERENCES public.payroll_lists(id) ON DELETE SET NULL,
  declaration_type TEXT NOT NULL CHECK (declaration_type IN ('pit_4r','pit_11','pit_8ar')),
  status TEXT NOT NULL DEFAULT 'draft',
  tax_year INTEGER NOT NULL,
  employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  gross_income NUMERIC(14,2) NOT NULL DEFAULT 0,
  tax_withheld NUMERIC(14,2) NOT NULL DEFAULT 0,
  document_url TEXT,
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pit_declarations_company ON public.pit_declarations(company_id, tax_year);
CREATE INDEX IF NOT EXISTS idx_pit_declarations_list ON public.pit_declarations(payroll_list_id);
CREATE INDEX IF NOT EXISTS idx_pit_declarations_employee ON public.pit_declarations(employee_id);

-- ==================== DOSTĘP ====================
-- RLS bez polityk + brak praw dla ról publicznych: czytać i pisać może tylko API (service_role).
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['documents','insurance_policies','employees','employment_contracts','absences','timesheets',
    'hr_documents','hr_alerts','payroll_lists','payroll_entries','payroll_audit_log','payroll_ai_validations',
    'zus_declarations','pit_declarations']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

COMMIT;

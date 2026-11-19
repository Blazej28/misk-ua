-- HR Module Tables

-- 1. Employees table
CREATE TABLE IF NOT EXISTS employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  
  -- Personal info
  first_name VARCHAR(255) NOT NULL,
  last_name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(20),
  pesel VARCHAR(11), -- Polish national ID
  position VARCHAR(255),
  department VARCHAR(255),
  hire_date DATE NOT NULL,
  birth_date DATE,
  
  -- Address
  street_address VARCHAR(255),
  city VARCHAR(255),
  postal_code VARCHAR(10),
  
  -- Employment status
  status VARCHAR(50) NOT NULL DEFAULT 'active', -- active, on_leave, terminated, suspended
  contract_type VARCHAR(50) NOT NULL DEFAULT 'employment_contract', -- employment_contract, civil_law, other
  
  -- Notes
  notes TEXT,
  
  -- Audit
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  
  UNIQUE(company_id, email),
  UNIQUE(company_id, pesel)
);

-- 2. Employment contracts
CREATE TABLE IF NOT EXISTS employment_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  
  -- Contract details
  contract_number VARCHAR(100) NOT NULL,
  contract_type VARCHAR(50) NOT NULL, -- employment_contract, civil_law, task_order, other
  start_date DATE NOT NULL,
  end_date DATE, -- NULL for permanent contracts
  is_permanent BOOLEAN DEFAULT FALSE,
  
  -- Salary info
  salary_gross DECIMAL(12, 2) NOT NULL,
  salary_currency VARCHAR(3) DEFAULT 'PLN',
  salary_type VARCHAR(50) DEFAULT 'monthly', -- monthly, hourly, project-based
  
  -- Work schedule
  hours_per_week INTEGER DEFAULT 40,
  work_location VARCHAR(255), -- office, remote, hybrid
  
  -- Document storage
  document_url VARCHAR(255), -- Stored in Supabase storage
  
  -- Status
  is_active BOOLEAN DEFAULT TRUE,
  termination_date DATE,
  termination_reason VARCHAR(255),
  
  -- Audit
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. Absences and leave
CREATE TABLE IF NOT EXISTS absences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  
  -- Dates
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  days_count INTEGER NOT NULL,
  
  -- Type
  absence_type VARCHAR(50) NOT NULL, -- vacation, sick_leave, unpaid, parental, sabbatical, other
  
  -- Status
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, approved, rejected, cancelled
  
  -- Additional info
  reason VARCHAR(255),
  notes TEXT,
  approved_by UUID REFERENCES auth.users(id),
  approved_at TIMESTAMP WITH TIME ZONE,
  
  -- Audit
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 4. Timesheets
CREATE TABLE IF NOT EXISTS timesheets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  
  -- Date range
  work_date DATE NOT NULL,
  
  -- Hours worked
  hours_worked DECIMAL(5, 2) NOT NULL,
  break_minutes INTEGER DEFAULT 0,
  
  -- Type
  work_type VARCHAR(50) DEFAULT 'normal', -- normal, overtime, night, weekend, holiday
  
  -- Status
  status VARCHAR(50) NOT NULL DEFAULT 'draft', -- draft, submitted, approved, rejected
  
  -- Additional info
  notes TEXT,
  approved_by UUID REFERENCES auth.users(id),
  approved_at TIMESTAMP WITH TIME ZONE,
  
  -- Audit
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 5. Payroll records
CREATE TABLE IF NOT EXISTS payroll_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  
  -- Month/period
  pay_period_start DATE NOT NULL,
  pay_period_end DATE NOT NULL,
  
  -- Earnings
  gross_salary DECIMAL(12, 2) NOT NULL,
  bonuses DECIMAL(12, 2) DEFAULT 0,
  overtime_pay DECIMAL(12, 2) DEFAULT 0,
  other_earnings DECIMAL(12, 2) DEFAULT 0,
  total_earnings DECIMAL(12, 2) NOT NULL,
  
  -- Deductions
  social_security DECIMAL(12, 2) DEFAULT 0,
  health_insurance DECIMAL(12, 2) DEFAULT 0,
  income_tax DECIMAL(12, 2) DEFAULT 0,
  other_deductions DECIMAL(12, 2) DEFAULT 0,
  total_deductions DECIMAL(12, 2) NOT NULL,
  
  -- Net salary
  net_salary DECIMAL(12, 2) NOT NULL,
  
  -- Status
  status VARCHAR(50) NOT NULL DEFAULT 'draft', -- draft, calculated, approved, paid
  paid_date DATE,
  
  -- Audit
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 6. HR Documents
CREATE TABLE IF NOT EXISTS hr_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id UUID REFERENCES employees(id) ON DELETE CASCADE,
  
  -- Document details
  document_type VARCHAR(100) NOT NULL, -- cv, contract, evaluation, certificate, medical, other
  document_name VARCHAR(255) NOT NULL,
  document_url VARCHAR(255) NOT NULL, -- Supabase storage path
  
  -- Dates
  upload_date TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  expiry_date DATE, -- For certificates, licenses, etc
  
  -- Status
  status VARCHAR(50) DEFAULT 'active', -- active, archived, expired
  
  -- Notes
  notes TEXT,
  
  -- Audit
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 7. Medical exams
CREATE TABLE IF NOT EXISTS medical_exams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  
  -- Exam details
  exam_type VARCHAR(100) NOT NULL, -- occupational_health, general_checkup, specific_exam, other
  exam_date DATE NOT NULL,
  next_exam_date DATE,
  
  -- Results
  result VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, normal, abnormal, conditional_approval, requires_action
  
  -- Doctor info
  doctor_name VARCHAR(255),
  clinic_name VARCHAR(255),
  
  -- Document
  document_url VARCHAR(255), -- Certificate/report
  
  -- Notes
  notes TEXT,
  
  -- Audit
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 8. BHP (Safety) Training
CREATE TABLE IF NOT EXISTS bhp_training (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  
  -- Training details
  training_type VARCHAR(100) NOT NULL, -- general_safety, workplace_specific, fire_safety, first_aid, other
  training_date DATE NOT NULL,
  next_training_date DATE,
  
  -- Results
  passed BOOLEAN NOT NULL DEFAULT TRUE,
  score INTEGER, -- 0-100
  
  -- Trainer info
  trainer_name VARCHAR(255),
  training_organization VARCHAR(255),
  
  -- Document
  certificate_url VARCHAR(255),
  
  -- Notes
  notes TEXT,
  
  -- Audit
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 9. HR Alerts & Deadlines
CREATE TABLE IF NOT EXISTS hr_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  
  -- Alert details
  alert_type VARCHAR(100) NOT NULL, -- contract_ending, license_expiring, medical_exam_due, training_due, other
  title VARCHAR(255) NOT NULL,
  description TEXT,
  
  -- Related entities
  employee_id UUID REFERENCES employees(id) ON DELETE CASCADE,
  contract_id UUID REFERENCES employment_contracts(id) ON DELETE CASCADE,
  
  -- Dates
  alert_date DATE NOT NULL,
  due_date DATE,
  
  -- Status
  status VARCHAR(50) NOT NULL DEFAULT 'active', -- active, completed, dismissed
  priority VARCHAR(50) DEFAULT 'normal', -- low, normal, high, critical
  
  -- Audit
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 10. HR Notes
CREATE TABLE IF NOT EXISTS hr_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  
  -- Note details
  note_type VARCHAR(50) DEFAULT 'general', -- general, performance, incident, warning, commendation
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  
  -- Related info
  related_to VARCHAR(100), -- contract_id, timesheet_id, etc
  
  -- Status
  is_confidential BOOLEAN DEFAULT FALSE,
  
  -- Audit
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for better query performance
CREATE INDEX idx_employees_company_id ON employees(company_id);
CREATE INDEX idx_employees_status ON employees(status);
CREATE INDEX idx_employment_contracts_company_id ON employment_contracts(company_id);
CREATE INDEX idx_employment_contracts_employee_id ON employment_contracts(employee_id);
CREATE INDEX idx_employment_contracts_is_active ON employment_contracts(is_active);
CREATE INDEX idx_absences_company_id ON absences(company_id);
CREATE INDEX idx_absences_employee_id ON absences(employee_id);
CREATE INDEX idx_absences_dates ON absences(start_date, end_date);
CREATE INDEX idx_timesheets_company_id ON timesheets(company_id);
CREATE INDEX idx_timesheets_employee_id ON timesheets(employee_id);
CREATE INDEX idx_timesheets_work_date ON timesheets(work_date);
CREATE INDEX idx_payroll_records_company_id ON payroll_records(company_id);
CREATE INDEX idx_payroll_records_employee_id ON payroll_records(employee_id);
CREATE INDEX idx_payroll_records_period ON payroll_records(pay_period_start, pay_period_end);
CREATE INDEX idx_hr_documents_company_id ON hr_documents(company_id);
CREATE INDEX idx_hr_documents_employee_id ON hr_documents(employee_id);
CREATE INDEX idx_medical_exams_company_id ON medical_exams(company_id);
CREATE INDEX idx_medical_exams_employee_id ON medical_exams(employee_id);
CREATE INDEX idx_bhp_training_company_id ON bhp_training(company_id);
CREATE INDEX idx_bhp_training_employee_id ON bhp_training(employee_id);
CREATE INDEX idx_hr_alerts_company_id ON hr_alerts(company_id);
CREATE INDEX idx_hr_alerts_employee_id ON hr_alerts(employee_id);
CREATE INDEX idx_hr_alerts_status ON hr_alerts(status);
CREATE INDEX idx_hr_notes_company_id ON hr_notes(company_id);
CREATE INDEX idx_hr_notes_employee_id ON hr_notes(employee_id);

-- Enable Row Level Security
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE employment_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE absences ENABLE ROW LEVEL SECURITY;
ALTER TABLE timesheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE medical_exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE bhp_training ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_notes ENABLE ROW LEVEL SECURITY;

-- Row Level Security Policies - Allow users to see data from their company only
CREATE POLICY "employees_company_access" ON employees
  FOR ALL USING (company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
  ));

CREATE POLICY "employment_contracts_company_access" ON employment_contracts
  FOR ALL USING (company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
  ));

CREATE POLICY "absences_company_access" ON absences
  FOR ALL USING (company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
  ));

CREATE POLICY "timesheets_company_access" ON timesheets
  FOR ALL USING (company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
  ));

CREATE POLICY "payroll_records_company_access" ON payroll_records
  FOR ALL USING (company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
  ));

CREATE POLICY "hr_documents_company_access" ON hr_documents
  FOR ALL USING (company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
  ));

CREATE POLICY "medical_exams_company_access" ON medical_exams
  FOR ALL USING (company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
  ));

CREATE POLICY "bhp_training_company_access" ON bhp_training
  FOR ALL USING (company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
  ));

CREATE POLICY "hr_alerts_company_access" ON hr_alerts
  FOR ALL USING (company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
  ));

CREATE POLICY "hr_notes_company_access" ON hr_notes
  FOR ALL USING (company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
  ));

-- ============================================================================
-- MIGRACJA: Dodanie pól do oznaczania danych testowych
-- Plik: scripts/migrate-test-data-flags.sql
-- Data: 2026-05
-- 
-- OPIS:
-- Dodaje kolumny is_test_data i test_batch_id do tabel finansowych,
-- aby umożliwić bezpieczne seedowanie i łatwe usuwanie danych testowych.
-- ============================================================================

-- TAX_OBLIGATIONS - główna tabela zobowiązań podatkowych
ALTER TABLE tax_obligations 
ADD COLUMN IF NOT EXISTS is_test_data BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS test_batch_id TEXT;

-- Indeks dla szybkiego filtrowania danych testowych
CREATE INDEX IF NOT EXISTS idx_tax_obligations_test_data 
ON tax_obligations(is_test_data, test_batch_id) 
WHERE is_test_data = true;

-- MONTHLY_ACCOUNTING_PERIODS - tabela okresów rozliczeniowych
ALTER TABLE monthly_accounting_periods 
ADD COLUMN IF NOT EXISTS is_test_data BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS test_batch_id TEXT;

CREATE INDEX IF NOT EXISTS idx_monthly_accounting_periods_test_data 
ON monthly_accounting_periods(is_test_data, test_batch_id) 
WHERE is_test_data = true;

-- DOCUMENTS - tabela dokumentów
ALTER TABLE documents 
ADD COLUMN IF NOT EXISTS is_test_data BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS test_batch_id TEXT;

CREATE INDEX IF NOT EXISTS idx_documents_test_data 
ON documents(is_test_data, test_batch_id) 
WHERE is_test_data = true;

-- INVOICES - tabela faktur
ALTER TABLE invoices 
ADD COLUMN IF NOT EXISTS is_test_data BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS test_batch_id TEXT;

CREATE INDEX IF NOT EXISTS idx_invoices_test_data 
ON invoices(is_test_data, test_batch_id) 
WHERE is_test_data = true;

-- APPROVALS - tabela zatwierdzeń
ALTER TABLE approvals 
ADD COLUMN IF NOT EXISTS is_test_data BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS test_batch_id TEXT;

CREATE INDEX IF NOT EXISTS idx_approvals_test_data 
ON approvals(is_test_data, test_batch_id) 
WHERE is_test_data = true;

-- ============================================================================
-- KONIEC MIGRACJI
-- ============================================================================

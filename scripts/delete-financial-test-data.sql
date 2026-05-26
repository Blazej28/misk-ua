-- ============================================================================
-- USUWANIE: Dane finansowe testowe
-- Plik: scripts/delete-financial-test-data.sql
-- 
-- UWAGA: Ten skrypt usuwa TYLKO dane oznaczone jako testowe z podanym batch_id.
-- Prawdziwe dane produkcyjne NIE zostaną usunięte.
-- ============================================================================

-- Batch ID do usunięcia
DO $$
DECLARE
    v_batch_id TEXT := 'seed_financial_last_3_months_v1';
    v_deleted_tax INT;
    v_deleted_periods INT;
    v_deleted_documents INT;
    v_deleted_invoices INT;
    v_deleted_approvals INT;
BEGIN
    -- Usuń zobowiązania podatkowe
    DELETE FROM tax_obligations 
    WHERE is_test_data = true AND test_batch_id = v_batch_id;
    GET DIAGNOSTICS v_deleted_tax = ROW_COUNT;
    
    -- Usuń okresy rozliczeniowe
    DELETE FROM monthly_accounting_periods 
    WHERE is_test_data = true AND test_batch_id = v_batch_id;
    GET DIAGNOSTICS v_deleted_periods = ROW_COUNT;
    
    -- Usuń dokumenty testowe (jeśli istnieją)
    BEGIN
        DELETE FROM documents 
        WHERE is_test_data = true AND test_batch_id = v_batch_id;
        GET DIAGNOSTICS v_deleted_documents = ROW_COUNT;
    EXCEPTION WHEN undefined_column THEN
        v_deleted_documents := 0;
        RAISE NOTICE 'Tabela documents nie ma kolumny is_test_data - pomijam';
    END;
    
    -- Usuń faktury testowe (jeśli istnieją)
    BEGIN
        DELETE FROM invoices 
        WHERE is_test_data = true AND test_batch_id = v_batch_id;
        GET DIAGNOSTICS v_deleted_invoices = ROW_COUNT;
    EXCEPTION WHEN undefined_column THEN
        v_deleted_invoices := 0;
        RAISE NOTICE 'Tabela invoices nie ma kolumny is_test_data - pomijam';
    END;
    
    -- Usuń zatwierdzenia testowe (jeśli istnieją)
    BEGIN
        DELETE FROM approvals 
        WHERE is_test_data = true AND test_batch_id = v_batch_id;
        GET DIAGNOSTICS v_deleted_approvals = ROW_COUNT;
    EXCEPTION WHEN undefined_column THEN
        v_deleted_approvals := 0;
        RAISE NOTICE 'Tabela approvals nie ma kolumny is_test_data - pomijam';
    END;
    
    RAISE NOTICE '=== PODSUMOWANIE USUWANIA ===';
    RAISE NOTICE 'Batch ID: %', v_batch_id;
    RAISE NOTICE 'tax_obligations: % rekordów', v_deleted_tax;
    RAISE NOTICE 'monthly_accounting_periods: % rekordów', v_deleted_periods;
    RAISE NOTICE 'documents: % rekordów', v_deleted_documents;
    RAISE NOTICE 'invoices: % rekordów', v_deleted_invoices;
    RAISE NOTICE 'approvals: % rekordów', v_deleted_approvals;
    RAISE NOTICE '=============================';
    
END $$;

-- Weryfikacja - pokaż czy zostały jakieś dane testowe
SELECT 
    'Pozostałe dane testowe' as info,
    (SELECT COUNT(*) FROM tax_obligations WHERE is_test_data = true) as tax_obligations,
    (SELECT COUNT(*) FROM monthly_accounting_periods WHERE is_test_data = true) as periods;

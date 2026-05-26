-- ============================================================================
-- SEED: Dane finansowe testowe za ostatnie 3 miesiące
-- Plik: scripts/seed-financial-test-data-last-3-months.sql
-- Data: 2026-05
-- Batch ID: seed_financial_last_3_months_v1
--
-- UWAGA: Ten skrypt jest IDEMPOTENTNY - usuwa stare dane z tym samym batch_id
-- przed dodaniem nowych. Można go uruchamiać wielokrotnie.
--
-- MIESIĄCE:
-- - 2026-05 (bieżący)
-- - 2026-04 (poprzedni)
-- - 2026-03 (dwa miesiące temu)
-- ============================================================================

-- Ustaw batch ID
DO $$
DECLARE
    v_batch_id TEXT := 'seed_financial_last_3_months_v1';
    v_company RECORD;
    v_months TEXT[] := ARRAY['2026-03', '2026-04', '2026-05'];
    v_month TEXT;
    v_month_idx INT;
    v_is_corp BOOLEAN;
    v_zus_amount NUMERIC;
    v_vat_amount NUMERIC;
    v_pit_cit_amount NUMERIC;
    v_revenue NUMERIC;
    v_costs NUMERIC;
    v_status TEXT;
    v_paid_amount NUMERIC;
    v_due_date DATE;
    v_add_ppk BOOLEAN;
    v_add_pfron BOOLEAN;
BEGIN
    -- ========================================================================
    -- KROK 1: Usuń stare dane testowe z tego batcha
    -- ========================================================================
    DELETE FROM tax_obligations 
    WHERE is_test_data = true AND test_batch_id = v_batch_id;
    
    DELETE FROM monthly_accounting_periods 
    WHERE is_test_data = true AND test_batch_id = v_batch_id;
    
    RAISE NOTICE 'Usunięto stare dane testowe z batch_id: %', v_batch_id;

    -- ========================================================================
    -- KROK 2: Iteruj przez wszystkie aktywne firmy
    -- ========================================================================
    FOR v_company IN 
        SELECT id, name 
        FROM companies 
        ORDER BY created_at
    LOOP
        RAISE NOTICE 'Przetwarzam firmę: % (%)', v_company.name, v_company.id;
        
        -- Sprawdź czy firma jest spółką (CIT) czy JDG (PIT)
        v_is_corp := (
            v_company.name ILIKE '%sp. z o.o.%' OR 
            v_company.name ILIKE '%s.a.%' OR 
            v_company.name ILIKE '%spółka%' OR
            v_company.name ILIKE '%task%' OR 
            v_company.name ILIKE '%goldfish%' OR
            v_company.name ILIKE '%rama%' OR
            v_company.name ILIKE '%szoszoni%'
        );
        
        -- Losowe dodanie PPK/PFRON dla niektórych firm
        v_add_ppk := random() < 0.25;
        v_add_pfron := random() < 0.15;
        
        -- ====================================================================
        -- KROK 3: Dla każdego miesiąca
        -- ====================================================================
        v_month_idx := 0;
        FOREACH v_month IN ARRAY v_months
        LOOP
            v_month_idx := v_month_idx + 1;
            
            -- Generuj losowe kwoty bazowe dla firmy w tym miesiącu
            v_zus_amount := 1600 + (random() * 1600)::INT; -- 1600-3200
            v_vat_amount := 800 + (random() * 11200)::INT; -- 800-12000
            
            IF v_is_corp THEN
                v_pit_cit_amount := 1000 + (random() * 14000)::INT; -- 1000-15000 CIT
            ELSE
                v_pit_cit_amount := 500 + (random() * 6500)::INT; -- 500-7000 PIT
            END IF;
            
            v_revenue := 15000 + (random() * 165000)::INT; -- 15000-180000
            v_costs := 5000 + (random() * 115000)::INT; -- 5000-120000
            
            -- Ustal status na podstawie miesiąca
            -- Najstarszy (2026-03): paid lub overdue dla niektórych
            -- Poprzedni (2026-04): paid lub partially_paid
            -- Bieżący (2026-05): pending
            
            -- ================================================================
            -- ZUS
            -- ================================================================
            IF v_month_idx = 1 THEN -- 2026-03
                IF random() < 0.8 THEN
                    v_status := 'paid';
                    v_paid_amount := v_zus_amount;
                ELSE
                    v_status := 'overdue';
                    v_paid_amount := 0;
                END IF;
            ELSIF v_month_idx = 2 THEN -- 2026-04
                IF random() < 0.7 THEN
                    v_status := 'paid';
                    v_paid_amount := v_zus_amount;
                ELSE
                    v_status := 'partially_paid';
                    v_paid_amount := (v_zus_amount * 0.5)::NUMERIC;
                END IF;
            ELSE -- 2026-05
                v_status := 'pending';
                v_paid_amount := 0;
            END IF;
            
            -- Data płatności: 20 dzień następnego miesiąca
            v_due_date := (v_month || '-01')::DATE + INTERVAL '1 month' + INTERVAL '19 days';
            
            INSERT INTO tax_obligations (
                company_id, month, tax_type, amount, due_date, status, 
                paid_amount, approved, is_test_data, test_batch_id, created_at, updated_at
            ) VALUES (
                v_company.id, v_month, 'ZUS', v_zus_amount, v_due_date, v_status,
                v_paid_amount, v_status = 'paid', true, v_batch_id, NOW(), NOW()
            );
            
            -- Dla spółek dodaj też ZUS_SPOLKA
            IF v_is_corp THEN
                INSERT INTO tax_obligations (
                    company_id, month, tax_type, amount, due_date, status,
                    paid_amount, approved, is_test_data, test_batch_id, created_at, updated_at
                ) VALUES (
                    v_company.id, v_month, 'ZUS_SPOLKA', v_zus_amount * 0.6, v_due_date, v_status,
                    v_paid_amount * 0.6, v_status = 'paid', true, v_batch_id, NOW(), NOW()
                );
            END IF;
            
            -- ================================================================
            -- VAT
            -- ================================================================
            IF v_month_idx = 1 THEN
                v_status := CASE WHEN random() < 0.9 THEN 'paid' ELSE 'overdue' END;
                v_paid_amount := CASE WHEN v_status = 'paid' THEN v_vat_amount ELSE 0 END;
            ELSIF v_month_idx = 2 THEN
                IF random() < 0.6 THEN
                    v_status := 'paid';
                    v_paid_amount := v_vat_amount;
                ELSIF random() < 0.8 THEN
                    v_status := 'partially_paid';
                    v_paid_amount := (v_vat_amount * 0.7)::NUMERIC;
                ELSE
                    v_status := 'pending';
                    v_paid_amount := 0;
                END IF;
            ELSE
                v_status := 'pending';
                v_paid_amount := 0;
            END IF;
            
            v_due_date := (v_month || '-01')::DATE + INTERVAL '1 month' + INTERVAL '24 days';
            
            INSERT INTO tax_obligations (
                company_id, month, tax_type, amount, due_date, status,
                paid_amount, approved, is_test_data, test_batch_id, created_at, updated_at
            ) VALUES (
                v_company.id, v_month, 'VAT', v_vat_amount, v_due_date, v_status,
                v_paid_amount, v_status = 'paid', true, v_batch_id, NOW(), NOW()
            );
            
            -- ================================================================
            -- PIT lub CIT
            -- ================================================================
            IF v_month_idx = 1 THEN
                v_status := CASE WHEN random() < 0.85 THEN 'paid' ELSE 'overdue' END;
                v_paid_amount := CASE WHEN v_status = 'paid' THEN v_pit_cit_amount ELSE 0 END;
            ELSIF v_month_idx = 2 THEN
                v_status := CASE WHEN random() < 0.75 THEN 'paid' ELSE 'pending' END;
                v_paid_amount := CASE WHEN v_status = 'paid' THEN v_pit_cit_amount ELSE 0 END;
            ELSE
                v_status := 'pending';
                v_paid_amount := 0;
            END IF;
            
            v_due_date := (v_month || '-01')::DATE + INTERVAL '1 month' + INTERVAL '19 days';
            
            INSERT INTO tax_obligations (
                company_id, month, tax_type, amount, due_date, status,
                paid_amount, approved, is_test_data, test_batch_id, created_at, updated_at
            ) VALUES (
                v_company.id, v_month, 
                CASE WHEN v_is_corp THEN 'CIT' ELSE 'PIT' END,
                v_pit_cit_amount, v_due_date, v_status,
                v_paid_amount, v_status = 'paid', true, v_batch_id, NOW(), NOW()
            );
            
            -- ================================================================
            -- PPK (dla wybranych firm)
            -- ================================================================
            IF v_add_ppk THEN
                INSERT INTO tax_obligations (
                    company_id, month, tax_type, amount, due_date, status,
                    paid_amount, approved, is_test_data, test_batch_id, created_at, updated_at
                ) VALUES (
                    v_company.id, v_month, 'PPK', 
                    250 + (random() * 750)::INT, -- 250-1000
                    (v_month || '-01')::DATE + INTERVAL '1 month' + INTERVAL '14 days',
                    CASE 
                        WHEN v_month_idx = 3 THEN 'pending'
                        WHEN random() < 0.8 THEN 'paid'
                        ELSE 'overdue'
                    END,
                    CASE WHEN v_month_idx < 3 AND random() < 0.8 THEN 250 + (random() * 750)::INT ELSE 0 END,
                    v_month_idx < 3, true, v_batch_id, NOW(), NOW()
                );
            END IF;
            
            -- ================================================================
            -- PFRON (dla wybranych firm)
            -- ================================================================
            IF v_add_pfron THEN
                INSERT INTO tax_obligations (
                    company_id, month, tax_type, amount, due_date, status,
                    paid_amount, approved, is_test_data, test_batch_id, created_at, updated_at
                ) VALUES (
                    v_company.id, v_month, 'PFRON',
                    500 + (random() * 2000)::INT, -- 500-2500
                    (v_month || '-01')::DATE + INTERVAL '1 month' + INTERVAL '19 days',
                    CASE 
                        WHEN v_month_idx = 3 THEN 'pending'
                        WHEN random() < 0.85 THEN 'paid'
                        ELSE 'partially_paid'
                    END,
                    CASE WHEN v_month_idx < 3 AND random() < 0.85 THEN 500 + (random() * 2000)::INT ELSE 0 END,
                    v_month_idx < 3, true, v_batch_id, NOW(), NOW()
                );
            END IF;
            
            -- ================================================================
            -- MONTHLY_ACCOUNTING_PERIODS
            -- ================================================================
            INSERT INTO monthly_accounting_periods (
                company_id, month, status,
                received_documents, missing_documents,
                documents_confirmed, 
                is_test_data, test_batch_id, created_at, updated_at
            ) VALUES (
                v_company.id, v_month,
                CASE 
                    WHEN v_month_idx = 1 THEN 'closed'
                    WHEN v_month_idx = 2 THEN 
                        CASE WHEN random() < 0.6 THEN 'settlement_ready' ELSE 'ready_for_approval' END
                    ELSE 
                        CASE 
                            WHEN random() < 0.3 THEN 'waiting_documents'
                            WHEN random() < 0.6 THEN 'incomplete'
                            ELSE 'checking'
                        END
                END,
                -- received_documents: 10-45 dla starszych, 5-20 dla bieżącego
                CASE WHEN v_month_idx < 3 THEN 10 + (random() * 35)::INT ELSE 5 + (random() * 15)::INT END,
                -- missing_documents: 0 dla zamkniętych, 0-5 dla bieżącego
                CASE 
                    WHEN v_month_idx = 1 THEN 0
                    WHEN v_month_idx = 2 THEN (random() * 2)::INT
                    ELSE (random() * 5)::INT
                END,
                -- documents_confirmed
                v_month_idx < 3,
                true, v_batch_id, NOW(), NOW()
            );
            
        END LOOP; -- months
        
    END LOOP; -- companies
    
    RAISE NOTICE 'Seed zakończony pomyślnie dla batch_id: %', v_batch_id;
    
END $$;

-- ============================================================================
-- PODSUMOWANIE - pokaż ile rekordów zostało dodanych
-- ============================================================================
SELECT 
    'tax_obligations' as table_name,
    COUNT(*) as test_records,
    COUNT(DISTINCT company_id) as companies,
    COUNT(DISTINCT month) as months
FROM tax_obligations 
WHERE is_test_data = true AND test_batch_id = 'seed_financial_last_3_months_v1'

UNION ALL

SELECT 
    'monthly_accounting_periods' as table_name,
    COUNT(*) as test_records,
    COUNT(DISTINCT company_id) as companies,
    COUNT(DISTINCT month) as months
FROM monthly_accounting_periods 
WHERE is_test_data = true AND test_batch_id = 'seed_financial_last_3_months_v1';

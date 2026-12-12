-- ROLLBACK: audyt bezpieczeństwa 12.12.2026
DROP TABLE IF EXISTS public.api_rate_hits;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('misk_activity_strip', 'gl_audit_log_guard', 'gl_snapshot_guard', 'fa_sale_date',
                        'ksef_invoice_set_sale_date', 'tax_obligations_replace_bank_history')
  LOOP
    EXECUTE format('ALTER FUNCTION %s RESET search_path', r.sig);
  END LOOP;

  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
      AND p.proname IN ('ksef_invoice_default_store', 'rls_auto_enable')
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC, anon, authenticated', r.sig);
  END LOOP;
END $$;

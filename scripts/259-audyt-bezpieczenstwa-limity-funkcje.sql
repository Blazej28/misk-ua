-- Audyt bezpieczeństwa 12.12.2026
-- 1) Limit zapytań z jednego IP dla tras bez logowania (lib/security/ip-rate-limit.ts).
-- 2) Stały search_path w funkcjach wskazanych przez doradcę Supabase.
-- 3) Funkcje SECURITY DEFINER bez prawa wykonania dla anon/authenticated (aplikacja używa tylko service_role).

CREATE TABLE IF NOT EXISTS public.api_rate_hits (
  id bigserial PRIMARY KEY,
  bucket text NOT NULL,
  key_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_rate_hits_lookup ON public.api_rate_hits (bucket, key_hash, created_at);
ALTER TABLE public.api_rate_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.api_rate_hits FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.api_rate_hits_id_seq FROM anon, authenticated;
GRANT ALL ON TABLE public.api_rate_hits TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.api_rate_hits_id_seq TO service_role;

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
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', r.sig);
  END LOOP;

  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
      AND p.proname IN ('ksef_invoice_default_store', 'rls_auto_enable')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END $$;

-- ============================================================
-- 199: funkcje SECURITY DEFINER bez prawa wywołania przez anon/authenticated (audyt zadanie 21)
--   Aplikacja woła je wyłącznie kluczem serwisowym (service_role). Do tej pory klucz publiczny (anon)
--   mógł je wywołać przez /rest/v1/rpc, np. podbić licznik numeracji faktur dowolnej firmy
--   (next_invoice_number) albo odczytać zajętość miejsca firmy (company_storage_bytes).
--   Tak samo jest już w bazie PL (TSK-Database).
-- Idempotentny. Wycofanie: 199-funkcje-tylko-serwer-ROLLBACK.sql
-- ============================================================
BEGIN;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.next_invoice_number(text,text,text)','public.increment_referral_uses(uuid)','public.company_storage_bytes(text,timestamptz)'] LOOP
    IF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
    END IF;
  END LOOP;
END $$;
COMMIT;

-- ROLLBACK 200: przywraca domyślne prawo wywołania funkcji (PUBLIC, anon, authenticated).
BEGIN;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.next_invoice_number(text,text,text)','public.increment_referral_uses(uuid)','public.company_storage_bytes(text,timestamptz)'] LOOP
    IF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC, anon, authenticated', f);
    END IF;
  END LOOP;
END $$;
COMMIT;

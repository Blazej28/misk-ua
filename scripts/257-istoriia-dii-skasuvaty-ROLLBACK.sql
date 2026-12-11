-- Wycofanie 257: wyzwalacze historii, funkcje „Cofnij” i zapisu pozycji, unikalny numer umowy.
-- Tabela company_activity_log zostaje (historia działań nie jest kasowana przy wycofaniu);
-- żeby ją usunąć, odkomentuj ostatnią linię.
BEGIN;
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT event_object_table FROM information_schema.triggers WHERE trigger_schema = 'public' AND trigger_name = 'trg_misk_activity' GROUP BY 1 LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_misk_activity ON public.%I', t);
  END LOOP;
END $$;
DROP FUNCTION IF EXISTS public.misk_activity_capture();
DROP FUNCTION IF EXISTS public.misk_activity_strip(jsonb);
DROP FUNCTION IF EXISTS public.misk_undo_ops(text[], text, text);
DROP FUNCTION IF EXISTS public.misk_replace_invoice_items(uuid, jsonb);
DROP INDEX IF EXISTS public.uq_hr_contract_register_number;
-- DROP TABLE IF EXISTS public.company_activity_log;
COMMIT;

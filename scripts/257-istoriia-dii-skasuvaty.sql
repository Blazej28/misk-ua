-- 257: Historia działań w firmie, przycisk „Cofnij”, ostrzeżenie „Ktoś zmienił to w międzyczasie”,
--      zapis pozycji faktury bez dubli, numery umów w Kadrach bez dubli
--
--   company_activity_log: kto (users.id), kiedy, w której firmie, jaki rekord i co zmienił (stan przed i po).
--     Zapisuje tylko zmiany zrobione przez zalogowaną osobę w aplikacji (nagłówek x-misk-user, który
--     createServiceRoleClient() dokłada do każdego zapisu). Automaty (KSeF, banki, crony) nie zaśmiecają historii.
--     Historia nie jest kasowana sama; czyści ją tylko właściciel firmy (API /api/historia, DELETE).
--   misk_undo_ops(): cofa wskazane operacje tej samej osoby w jednej transakcji. Odmawia, gdy rekord zmienił
--     potem ktoś inny albo gdy zmiany nie da się bezpiecznie cofnąć (np. wystawiona faktura, KSeF).
--   Ostrzeżenie o cudzej zmianie: gdy żądanie niesie nagłówki x-misk-edit („tabela:id”) i x-misk-since,
--     a ktoś inny zmienił ten rekord (albo jego pozycje) po tej chwili, zapis jest przerywany błędem MISK_CONFLICT.
--     Nagłówek x-misk-force: 1 = „Zapisz mimo to”.
--   misk_replace_invoice_items(): usunięcie i wstawienie pozycji faktury w jednej transakcji z blokadą faktury
--     (dwa równoczesne autozapisy nie dublują już pozycji).
--   uq_hr_contract_register_number: numer umowy w Kadrach unikalny w firmie.
--
-- Można uruchomić wielokrotnie. Wycofanie: 257-istoriia-dii-skasuvaty-ROLLBACK.sql

BEGIN;

CREATE TABLE IF NOT EXISTS public.company_activity_log (
  id bigserial PRIMARY KEY,
  company_id text NOT NULL,
  actor text NOT NULL,
  op_id text NOT NULL,
  table_name text NOT NULL,
  row_key text,
  parent_key text,
  action text NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  record_label text,
  page text,
  old_data jsonb,
  new_data jsonb,
  undoable boolean NOT NULL DEFAULT true,
  undo_block text,
  undone_at timestamptz,
  undone_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_company_activity_company ON public.company_activity_log(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_company_activity_actor ON public.company_activity_log(actor, company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_company_activity_op ON public.company_activity_log(op_id);
CREATE INDEX IF NOT EXISTS idx_company_activity_row ON public.company_activity_log(table_name, row_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_company_activity_parent ON public.company_activity_log(parent_key, created_at DESC) WHERE parent_key IS NOT NULL;
ALTER TABLE public.company_activity_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_activity_log FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role on company_activity_log" ON public.company_activity_log;
CREATE POLICY "Service role on company_activity_log" ON public.company_activity_log FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Usuwa z kopii wiersza sekrety i bardzo duże wartości (XML, tekst z OCR). Zwraca też nazwy usuniętych pól.
CREATE OR REPLACE FUNCTION public.misk_activity_strip(d jsonb, OUT kept jsonb, OUT removed text[])
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  removed := ARRAY[]::text[];
  IF d IS NULL THEN kept := NULL; RETURN; END IF;
  SELECT coalesce(jsonb_object_agg(key, value) FILTER (WHERE NOT skip), '{}'::jsonb),
         coalesce(array_agg(key) FILTER (WHERE skip), ARRAY[]::text[])
    INTO kept, removed
  FROM (
    SELECT key, value,
      (key ~* '(password|secret|token|_enc$|encrypted|private_key|api_key|xml|embedding|base64)'
        OR pg_column_size(value) > 16384) AS skip
    FROM jsonb_each(d)
  ) x;
END;
$$;

-- Zapis do historii (wyzwalacz AFTER na tabelach z danymi firm)
CREATE OR REPLACE FUNCTION public.misk_activity_capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  h json;
  v_actor text;
  v_op text;
  o jsonb;
  n jsonb;
  d_old jsonb;
  d_new jsonb;
  r jsonb;
  v_company text;
  v_row text;
  v_parent text;
  v_label text;
  v_block text;
  s_old record;
  s_new record;
  v_edit text;
  v_since timestamptz;
  v_conf record;
BEGIN
  IF coalesce(current_setting('misk.undo_running', true), '') = 'on' THEN RETURN NULL; END IF;
  BEGIN
    h := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN others THEN
    h := NULL;
  END;
  v_actor := left(nullif(h ->> 'x-misk-user', ''), 80);
  IF v_actor IS NULL THEN RETURN NULL; END IF;
  v_op := left(coalesce(nullif(h ->> 'x-misk-op', ''), 'tx:' || txid_current()::text), 120);

  IF tg_op = 'UPDATE' THEN
    o := to_jsonb(OLD);
    n := to_jsonb(NEW);
    SELECT jsonb_object_agg(key, value) INTO d_old FROM jsonb_each(o)
      WHERE key NOT IN ('updated_at', 'last_seen_at', 'issuing_at') AND (n -> key) IS DISTINCT FROM value;
    IF d_old IS NULL THEN RETURN NULL; END IF;
    SELECT jsonb_object_agg(key, n -> key) INTO d_new FROM jsonb_each(d_old);
  ELSIF tg_op = 'DELETE' THEN
    o := to_jsonb(OLD);
    d_old := o;
  ELSE
    n := to_jsonb(NEW);
    d_new := n;
  END IF;
  r := coalesce(n, o);

  v_row := r ->> 'id';
  v_parent := coalesce(r ->> 'invoice_id', r ->> 'project_id', r ->> 'worker_id', r ->> 'offer_id');
  IF tg_table_name = 'companies' THEN
    v_company := r ->> 'id';
  ELSE
    v_company := r ->> 'company_id';
  END IF;
  IF v_company IS NULL AND tg_table_name = 'sales_invoice_items' THEN
    SELECT company_id::text INTO v_company FROM public.sales_invoices WHERE id::text = r ->> 'invoice_id';
  END IF;
  IF v_company IS NULL THEN RETURN NULL; END IF;

  -- „Ktoś zmienił to w międzyczasie”: tylko dla rekordu wskazanego przez formularz (x-misk-edit)
  v_edit := nullif(h ->> 'x-misk-edit', '');
  IF v_edit IS NOT NULL AND tg_op <> 'INSERT' AND coalesce(h ->> 'x-misk-force', '') <> '1' THEN
    BEGIN
      v_since := (h ->> 'x-misk-since')::timestamptz;
    EXCEPTION WHEN others THEN
      v_since := NULL;
    END;
    IF v_since IS NOT NULL AND split_part(v_edit, ':', 2) IN (v_row, v_parent) THEN
      SELECT l.actor, l.created_at, coalesce(u.name, u.email, 'інша особа') AS who INTO v_conf
      FROM public.company_activity_log l
      LEFT JOIN public.users u ON u.id::text = l.actor
      WHERE l.created_at > v_since
        AND l.actor <> v_actor
        AND l.undone_at IS NULL
        AND (l.row_key = split_part(v_edit, ':', 2) OR l.parent_key = split_part(v_edit, ':', 2))
      ORDER BY l.created_at DESC
      LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'MISK_CONFLICT|%|%', v_conf.who, to_char(v_conf.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  SELECT * INTO s_old FROM public.misk_activity_strip(d_old);
  SELECT * INTO s_new FROM public.misk_activity_strip(d_new);

  -- Czego „Cofnij” nie ruszy
  IF v_row IS NULL THEN
    v_block := 'Цю зміну неможливо скасувати автоматично.';
  ELSIF tg_table_name = 'sales_invoices' AND (
      (tg_op <> 'DELETE' AND n ->> 'status' = 'issued' AND (o IS NULL OR o ->> 'status' IS DISTINCT FROM 'issued'))
      OR (tg_op = 'DELETE' AND (o ->> 'status' = 'issued' OR o ->> 'ksef_number' IS NOT NULL))
      OR (tg_op = 'UPDATE' AND EXISTS (SELECT 1 FROM jsonb_object_keys(d_new) k WHERE k LIKE 'ksef%' OR k = 'number'))
    ) THEN
    v_block := 'Виписаний рахунок неможливо скасувати. Зробіть коригування або анулюйте рахунок.';
  ELSIF tg_table_name = 'companies' AND tg_op = 'DELETE' THEN
    v_block := 'Видалення фірми неможливо скасувати.';
  ELSIF cardinality(s_old.removed) > 0 AND tg_op = 'DELETE' THEN
    v_block := 'Цей запис мав дані, які історія не зберігає – його неможливо відновити.';
  ELSIF cardinality(s_new.removed) > 0 AND tg_op = 'UPDATE' THEN
    v_block := 'Ця зміна стосувалася даних, які історія не зберігає.';
  END IF;

  v_label := left(coalesce(
    r ->> 'number', r ->> 'invoice_number', r ->> 'name', r ->> 'title', r ->> 'full_name',
    nullif(trim(coalesce(r ->> 'first_name', '') || ' ' || coalesce(r ->> 'last_name', '')), ''),
    r ->> 'file_name', r ->> 'filename', r ->> 'original_name', r ->> 'code', r ->> 'description', r ->> 'label'
  ), 160);

  INSERT INTO public.company_activity_log
    (company_id, actor, op_id, table_name, row_key, parent_key, action, record_label, page, old_data, new_data, undoable, undo_block)
  VALUES (
    v_company, v_actor, v_op, tg_table_name, v_row, v_parent, tg_op, v_label,
    left(nullif(h ->> 'x-misk-page', ''), 200),
    s_old.kept, s_new.kept, v_block IS NULL, v_block
  );
  RETURN NULL;
END;
$$;

-- Cofnięcie operacji jednej osoby (od najnowszej zmiany). Zwraca liczbę cofniętych zmian.
CREATE OR REPLACE FUNCTION public.misk_undo_ops(p_ops text[], p_actor text, p_company text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l record;
  cur jsonb;
  later record;
  k text;
  cols text;
  sets text;
  cnt integer := 0;
BEGIN
  PERFORM set_config('misk.undo_running', 'on', true);
  FOR l IN
    SELECT * FROM public.company_activity_log
    WHERE op_id = ANY(p_ops) AND company_id = p_company AND undone_at IS NULL
    ORDER BY id DESC
    FOR UPDATE
  LOOP
    IF l.actor <> p_actor THEN
      RAISE EXCEPTION 'Скасувати можна лише власні зміни.' USING ERRCODE = 'P0001';
    END IF;
    IF NOT l.undoable THEN
      RAISE EXCEPTION '%', coalesce(l.undo_block, 'Цю зміну неможливо скасувати.') USING ERRCODE = 'P0001';
    END IF;
    IF to_regclass(format('public.%I', l.table_name)) IS NULL THEN
      RAISE EXCEPTION 'Цю зміну вже неможливо скасувати.' USING ERRCODE = 'P0001';
    END IF;

    -- Ktoś inny zmienił ten rekord później?
    SELECT a.created_at, coalesce(u.name, u.email, 'інша особа') AS who INTO later
    FROM public.company_activity_log a
    LEFT JOIN public.users u ON u.id::text = a.actor
    WHERE a.table_name = l.table_name AND a.row_key = l.row_key AND a.id > l.id
      AND a.undone_at IS NULL AND NOT (a.op_id = ANY(p_ops))
    ORDER BY a.id DESC LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'Неможливо скасувати: «%» потім змінив(ла) %. Спочатку скасуйте новіші зміни або виправте вручну.',
        coalesce(l.record_label, 'запис'), later.who USING ERRCODE = 'P0001';
    END IF;

    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE t.id::text = $1', l.table_name) INTO cur USING l.row_key;

    IF l.action = 'INSERT' THEN
      IF cur IS NOT NULL THEN
        EXECUTE format('DELETE FROM public.%I WHERE id::text = $1', l.table_name) USING l.row_key;
      END IF;
    ELSIF l.action = 'UPDATE' THEN
      IF cur IS NULL THEN
        RAISE EXCEPTION 'Неможливо скасувати: «%» пізніше видалено.', coalesce(l.record_label, 'запис') USING ERRCODE = 'P0001';
      END IF;
      FOR k IN SELECT jsonb_object_keys(l.new_data) LOOP
        IF (cur -> k) IS DISTINCT FROM (l.new_data -> k) THEN
          RAISE EXCEPTION 'Неможливо скасувати: «%» змінився тим часом.', coalesce(l.record_label, 'запис') USING ERRCODE = 'P0001';
        END IF;
      END LOOP;
      SELECT string_agg(format('%I = r.%I', a.attname, a.attname), ', ') INTO sets
      FROM pg_attribute a
      WHERE a.attrelid = format('public.%I', l.table_name)::regclass AND a.attnum > 0 AND NOT a.attisdropped
        AND a.attgenerated = '' AND l.old_data ? a.attname;
      IF sets IS NOT NULL THEN
        EXECUTE format('UPDATE public.%I t SET %s FROM jsonb_populate_record(NULL::public.%I, $1) r WHERE t.id::text = $2',
          l.table_name, sets, l.table_name) USING l.old_data, l.row_key;
      END IF;
    ELSE
      IF cur IS NULL THEN
        SELECT string_agg(format('%I', a.attname), ', ') INTO cols
        FROM pg_attribute a
        WHERE a.attrelid = format('public.%I', l.table_name)::regclass AND a.attnum > 0 AND NOT a.attisdropped
          AND a.attgenerated = '' AND l.old_data ? a.attname;
        EXECUTE format('INSERT INTO public.%I (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)',
          l.table_name, cols, cols, l.table_name) USING l.old_data;
      END IF;
    END IF;

    UPDATE public.company_activity_log SET undone_at = now(), undone_by = p_actor WHERE id = l.id;
    cnt := cnt + 1;
  END LOOP;
  RETURN cnt;
END;
$$;

-- Pozycje faktury: usuń i wstaw w jednej transakcji, z blokadą faktury
CREATE OR REPLACE FUNCTION public.misk_replace_invoice_items(p_invoice_id uuid, p_items jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cols text;
BEGIN
  PERFORM 1 FROM public.sales_invoices WHERE id = p_invoice_id FOR UPDATE;
  DELETE FROM public.sales_invoice_items WHERE invoice_id = p_invoice_id;
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN RETURN; END IF;
  SELECT string_agg(format('%I', a.attname), ', ') INTO cols
  FROM pg_attribute a
  WHERE a.attrelid = 'public.sales_invoice_items'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
    AND a.attname <> 'invoice_id'
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) e WHERE e ? a.attname);
  EXECUTE format(
    'INSERT INTO public.sales_invoice_items (invoice_id, %s) SELECT $1, %s FROM jsonb_populate_recordset(NULL::public.sales_invoice_items, $2)',
    cols, cols
  ) USING p_invoice_id, p_items;
END;
$$;

REVOKE ALL ON FUNCTION public.misk_activity_capture() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.misk_undo_ops(text[], text, text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.misk_replace_invoice_items(uuid, jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.misk_undo_ops(text[], text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.misk_replace_invoice_items(uuid, jsonb) TO service_role;

-- Tabele, których zmiany trafiają do historii (tylko istniejące i z kolumną id)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'companies', 'company_users', 'company_invitations', 'company_bank_accounts', 'invoice_settings',
    'sales_invoices', 'sales_invoice_items', 'sales_invoice_payments', 'purchase_invoice_payments', 'recurring_invoices',
    'ksef_imported_invoices', 'invoice_line_allocations', 'archived_invoices', 'sales_offers',
    'invoice_contractors', 'contractor_payment_terms', 'invoice_products', 'invoice_categories',
    'documents', 'company_doc_folders', 'record_comments', 'company_stamps', 'email_signatures',
    'projects', 'project_budget_lines', 'project_expenses', 'project_contracts',
    'bank_transactions', 'company_cash_entries', 'company_financing', 'supplier_prepaid_accounts', 'tax_obligations',
    'attendance_workers', 'attendance_worker_documents', 'hr_contract_register', 'hr_contract_templates', 'employees',
    'payroll_lists', 'absences', 'insurance_policies', 'vehicles', 'vehicle_trips', 'leases', 'company_contracts',
    'site_protocols', 'work_protocols', 'site_workers', 'accounting_notes', 'business_trips', 'purchase_notices',
    'tools', 'tool_categories', 'tool_places', 'tire_customers', 'tire_sets', 'tire_stays',
    'booking_appointments', 'booking_services', 'warehouse_items', 'costing_materials'
  ] LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = 'id') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_misk_activity ON public.%I', t);
      EXECUTE format('CREATE TRIGGER trg_misk_activity AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture()', t);
    END IF;
  END LOOP;
END $$;

-- Numer umowy w Kadrach: jeden w firmie
CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_contract_register_number
  ON public.hr_contract_register(company_id, number) WHERE doc_type = 'contract' AND number IS NOT NULL;

COMMIT;

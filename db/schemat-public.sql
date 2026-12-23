-- Schemat bazy (public, bez danych) – plik generowany automatycznie przez .github/workflows/schemat-bazy.yml.
-- Nie edytuj ręcznie: zmiany w bazie robi się migracjami scripts/NNN-*.sql.
--
-- PostgreSQL database dump
--



SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA public;


--
-- Name: comm_package_return(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.comm_package_return(p_take_key text, p_return_key text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  l public.comm_ledger%ROWTYPE;
  v_units INTEGER;
BEGIN
  SELECT * INTO l FROM public.comm_ledger WHERE idempotency_key = p_take_key;
  IF NOT FOUND OR l.package_id IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.comm_ledger WHERE idempotency_key = p_return_key) THEN RETURN false; END IF;
  v_units := COALESCE((l.meta->>'units')::INTEGER, 1);
  UPDATE public.comm_company_packages SET used = GREATEST(0, used - v_units),
    status = CASE WHEN status = 'used' THEN 'active' ELSE status END
    WHERE id = l.package_id;
  INSERT INTO public.comm_ledger (company_id, kind, amount, currency, message_id, package_id, idempotency_key, meta)
    VALUES (l.company_id, 'package_return', 0, l.currency, l.message_id, l.package_id, p_return_key, l.meta);
  RETURN true;
END $$;


--
-- Name: comm_package_take(text, text, text, integer, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.comm_package_take(p_company text, p_channel text, p_category text, p_units integer, p_key text, p_message_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  p public.comm_company_packages%ROWTYPE;
  v_existing UUID;
BEGIN
  SELECT package_id INTO v_existing FROM public.comm_ledger WHERE idempotency_key = p_key;
  IF FOUND THEN RETURN v_existing; END IF;
  SELECT * INTO p FROM public.comm_company_packages
    WHERE company_id = p_company AND channel = p_channel AND status = 'active'
      AND (category IS NULL OR category = p_category)
      AND (expires_at IS NULL OR expires_at > now())
      AND quantity - used >= p_units
    ORDER BY expires_at NULLS LAST, purchased_at
    LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.comm_company_packages SET used = used + p_units,
    status = CASE WHEN used + p_units >= quantity THEN 'used' ELSE status END
    WHERE id = p.id;
  INSERT INTO public.comm_ledger (company_id, kind, amount, currency, message_id, package_id, idempotency_key, meta)
    VALUES (p_company, 'package_use', 0, p.currency, p_message_id, p.id, p_key, jsonb_build_object('units', p_units, 'category', p_category));
  RETURN p.id;
END $$;


--
-- Name: comm_wallet_apply(text, text, numeric, text, text, boolean, boolean, uuid, uuid, jsonb, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.comm_wallet_apply(p_company text, p_currency text, p_amount numeric, p_kind text, p_key text, p_allow_negative boolean DEFAULT false, p_check_limits boolean DEFAULT false, p_message_id uuid DEFAULT NULL::uuid, p_package_id uuid DEFAULT NULL::uuid, p_meta jsonb DEFAULT '{}'::jsonb, p_note text DEFAULT NULL::text, p_created_by text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  w public.comm_wallets%ROWTYPE;
  v_spent_day NUMERIC; v_spent_month NUMERIC; v_new NUMERIC;
BEGIN
  INSERT INTO public.comm_wallets (company_id, currency) VALUES (p_company, p_currency) ON CONFLICT (company_id) DO NOTHING;
  SELECT * INTO w FROM public.comm_wallets WHERE company_id = p_company FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.comm_ledger WHERE idempotency_key = p_key) THEN
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'balance', w.balance);
  END IF;
  IF p_amount < 0 AND p_check_limits THEN
    IF w.blocked THEN RETURN jsonb_build_object('ok', false, 'reason', 'blocked', 'balance', w.balance); END IF;
    SELECT COALESCE(SUM(-amount), 0) INTO v_spent_day FROM public.comm_ledger
      WHERE company_id = p_company AND kind IN ('hold','release','charge_diff','refund_diff')
        AND created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Kyiv') AT TIME ZONE 'Europe/Kyiv';
    IF w.daily_limit > 0 AND v_spent_day - p_amount > w.daily_limit THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'daily_limit', 'balance', w.balance);
    END IF;
    SELECT COALESCE(SUM(-amount), 0) INTO v_spent_month FROM public.comm_ledger
      WHERE company_id = p_company AND kind IN ('hold','release','charge_diff','refund_diff')
        AND created_at >= date_trunc('month', now() AT TIME ZONE 'Europe/Kyiv') AT TIME ZONE 'Europe/Kyiv';
    IF w.monthly_limit > 0 AND v_spent_month - p_amount > w.monthly_limit THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'monthly_limit', 'balance', w.balance);
    END IF;
  END IF;
  v_new := w.balance + p_amount;
  IF p_amount < 0 AND NOT p_allow_negative AND v_new < 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'balance', 'balance', w.balance);
  END IF;
  UPDATE public.comm_wallets SET balance = v_new, updated_at = now(),
    low_notified_at = CASE WHEN v_new > low_balance_threshold THEN NULL ELSE low_notified_at END
    WHERE company_id = p_company;
  INSERT INTO public.comm_ledger (company_id, kind, amount, currency, balance_after, message_id, package_id, idempotency_key, meta, note, created_by)
    VALUES (p_company, p_kind, p_amount, w.currency, v_new, p_message_id, p_package_id, p_key, COALESCE(p_meta, '{}'::jsonb), p_note, p_created_by);
  RETURN jsonb_build_object('ok', true, 'balance', v_new, 'threshold', w.low_balance_threshold, 'low_notified_at', w.low_notified_at);
END $$;


--
-- Name: company_data_footprint(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.company_data_footprint() RETURNS TABLE(company_id text, table_name text, row_count bigint, row_bytes bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
#variable_conflict use_column
declare
  r record;
begin
  for r in
    select c.relname
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and a.attname = 'company_id'
      and not a.attisdropped
      and left(c.relname, 1) <> '_'
  loop
    return query execute format(
      'select t.company_id::text, %L::text, count(*)::bigint, coalesce(sum(pg_column_size(t.*)), 0)::bigint
         from public.%I t where t.company_id is not null group by 1',
      r.relname, r.relname);
  end loop;
end
$$;


--
-- Name: company_data_size(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.company_data_size() RETURNS TABLE(company_id text, row_count bigint, row_bytes bigint, top_tables jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with f as (select * from public.company_data_footprint()),
  ranked as (
    select f.*, row_number() over (partition by f.company_id order by f.row_bytes desc) rn from f
  )
  select r.company_id,
         sum(r.row_count)::bigint,
         sum(r.row_bytes)::bigint,
         coalesce(jsonb_agg(jsonb_build_object('table', r.table_name, 'rows', r.row_count, 'bytes', r.row_bytes)
                   order by r.row_bytes desc) filter (where r.rn <= 5), '[]'::jsonb)
  from ranked r
  group by r.company_id
$$;


--
-- Name: company_storage_bytes(text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.company_storage_bytes(p_company text, p_until timestamp with time zone) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'storage'
    AS $$
  select
    coalesce((select sum(octet_length(k.xml_content)) from public.ksef_imported_invoices k
              where k.company_id = p_company and k.xml_content is not null
                and coalesce(k.xml_downloaded_at, k.created_at) < p_until), 0)
  + coalesce((select sum(d.file_size) from public.documents d
              where d.company_id = p_company and d.created_at < p_until), 0)
  + coalesce((select sum((o.metadata->>'size')::bigint) from storage.objects o
              where left(o.name, length(p_company) + 1) = p_company || '/' and o.created_at < p_until), 0)
$$;


--
-- Name: fa_sale_date(text, date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fa_sale_date(xml text, fallback date) RETURNS date
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE v text;
BEGIN
  IF xml IS NULL THEN RETURN fallback; END IF;
  v := coalesce(
    substring(xml from '<(?:[A-Za-z0-9_]+:)?P_6>\s*([0-9]{4}-[0-9]{2}-[0-9]{2})'),
    substring(xml from '<(?:[A-Za-z0-9_]+:)?P_6_Do>\s*([0-9]{4}-[0-9]{2}-[0-9]{2})')
  );
  IF v IS NULL THEN RETURN fallback; END IF;
  RETURN make_date(substr(v, 1, 4)::int, substr(v, 6, 2)::int, substr(v, 9, 2)::int);
EXCEPTION WHEN others THEN
  RETURN fallback;
END $$;


--
-- Name: increment_referral_uses(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.increment_referral_uses(code_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  UPDATE accountant_referral_codes
  SET uses_count = uses_count + 1
  WHERE id = code_id;
END;
$$;


--
-- Name: ksef_invoice_default_store(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ksef_invoice_default_store() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NEW.store_id IS NULL AND NEW.subject_type = 'Subject2' THEN
    IF NEW.seller_nip IS NOT NULL AND btrim(NEW.seller_nip) <> '' THEN
      SELECT k.store_id INTO NEW.store_id
      FROM public.ksef_imported_invoices k
      WHERE k.company_id = NEW.company_id AND k.seller_nip = NEW.seller_nip AND k.store_id IS NOT NULL
      ORDER BY k.created_at DESC
      LIMIT 1;
    END IF;
    IF NEW.store_id IS NULL THEN
      SELECT s.id INTO NEW.store_id
      FROM public.invoice_stores s
      WHERE s.company_id = NEW.company_id AND lower(btrim(s.name)) = 'inny' AND s.archived_at IS NULL
      LIMIT 1;
    END IF;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: ksef_invoice_set_sale_date(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ksef_invoice_set_sale_date() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  NEW.sale_date := public.fa_sale_date(NEW.xml_content, NEW.issue_date);
  RETURN NEW;
END $$;


--
-- Name: misk_activity_capture(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.misk_activity_capture() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


--
-- Name: misk_activity_strip(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.misk_activity_strip(d jsonb, OUT kept jsonb, OUT removed text[]) RETURNS record
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $_$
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
$_$;


--
-- Name: misk_phone_key(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.misk_phone_key(p text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT CASE
    WHEN d = '' THEN NULL
    WHEN length(d) = 9 THEN '380' || d
    WHEN length(d) = 10 AND left(d, 1) = '0' THEN '380' || substr(d, 2)
    ELSE d
  END
  FROM (SELECT regexp_replace(coalesce(p, ''), '\D', '', 'g') AS d) x
$$;


--
-- Name: misk_private_purchase_not_booked(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.misk_private_purchase_not_booked() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NEW.private_status IS NOT NULL THEN
    NEW.booking_type := 'none';
    NEW.kpir_category := NULL;
    NEW.booking_date := NULL;
    NEW.booked_at := NULL;
    NEW.booked_by := NULL;
    NEW.vat_deduction := NULL;
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: misk_replace_invoice_items(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.misk_replace_invoice_items(p_invoice_id uuid, p_items jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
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
$_$;


--
-- Name: misk_undo_ops(text[], text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.misk_undo_ops(p_ops text[], p_actor text, p_company text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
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
$_$;


--
-- Name: misk_users_phone_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.misk_users_phone_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE k text;
BEGIN
  IF NEW.phone IS NULL OR NEW.phone = '' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.phone IS NOT DISTINCT FROM NEW.phone
     AND OLD.is_demo IS NOT DISTINCT FROM NEW.is_demo AND OLD.role IS NOT DISTINCT FROM NEW.role THEN
    RETURN NEW;
  END IF;
  k := public.misk_phone_key(NEW.phone);
  IF k IS NULL THEN RETURN NEW; END IF;
  IF NEW.is_demo IS TRUE THEN
    IF EXISTS (SELECT 1 FROM public.users o WHERE o.id <> NEW.id AND public.misk_phone_key(o.phone) = k) THEN
      NEW.phone := NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.role IS DISTINCT FROM 'super_admin' AND EXISTS (
       SELECT 1 FROM public.users o
        WHERE o.id <> NEW.id AND o.is_demo IS NOT TRUE AND o.role IS DISTINCT FROM 'super_admin'
          AND public.misk_phone_key(o.phone) = k) THEN
    RAISE EXCEPTION 'phone_taken: numer jest już przypisany do innego konta' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: miska_learning_category(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.miska_learning_category() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_outcome text;
  v_source text;
  v_proposed text;
BEGIN
  IF NEW.subject_type IS DISTINCT FROM 'Subject2' THEN
    RETURN NEW;
  END IF;
  -- Kategoria ręczna nie ma źródła automatycznego
  IF NOT NEW.category_ai THEN
    NEW.category_source := NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.category_ai AND NEW.category_id IS NOT NULL THEN
      v_outcome := 'proposed';
      v_source := coalesce(NEW.category_source, 'ai');
      v_proposed := NEW.category_id::text;
    END IF;
  ELSE
    IF NEW.category_ai AND NEW.category_id IS NOT NULL
       AND (NOT OLD.category_ai OR OLD.category_id IS DISTINCT FROM NEW.category_id) THEN
      v_outcome := 'proposed';
      v_source := coalesce(NEW.category_source, 'ai');
      v_proposed := NEW.category_id::text;
    ELSIF OLD.category_ai AND NOT NEW.category_ai AND OLD.category_id IS NOT NULL THEN
      v_source := coalesce(OLD.category_source, 'ai');
      v_proposed := OLD.category_id::text;
      v_outcome := CASE WHEN NEW.category_id IS NOT DISTINCT FROM OLD.category_id THEN 'confirmed' ELSE 'corrected' END;
    ELSIF NOT OLD.category_ai AND NOT NEW.category_ai AND NEW.category_id IS NOT NULL
       AND OLD.category_id IS DISTINCT FROM NEW.category_id THEN
      v_outcome := 'manual';
    END IF;
  END IF;

  IF v_outcome IS NOT NULL THEN
    INSERT INTO public.miska_learning_events (company_id, invoice_id, kind, source, outcome, proposed_value, final_value, seller_nip, seller_name)
    VALUES (NEW.company_id, CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE NEW.id END, 'category', v_source, v_outcome, v_proposed,
            CASE WHEN v_outcome = 'proposed' THEN NULL ELSE NEW.category_id::text END, NEW.seller_nip, left(NEW.seller_name, 200));
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: miska_refresh_learned_patterns(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.miska_refresh_learned_patterns(p_min_companies integer DEFAULT 3) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_count integer;
BEGIN
  WITH d AS (
    SELECT k.company_id,
           'nip:' || regexp_replace(k.seller_nip, '\D', '', 'g') AS skey,
           lower(trim(c.name)) AS cat,
           row_number() OVER (PARTITION BY k.company_id, regexp_replace(k.seller_nip, '\D', '', 'g') ORDER BY k.updated_at DESC) AS rn
    FROM public.ksef_imported_invoices k
    JOIN public.invoice_categories c ON c.id = k.category_id
    WHERE k.subject_type = 'Subject2' AND NOT k.category_ai AND k.category_id IS NOT NULL
      AND length(regexp_replace(coalesce(k.seller_nip, ''), '\D', '', 'g')) >= 8
  ), r AS (
    -- reguła firmy: 2 ostatnie decyzje zgodne
    SELECT company_id, skey, min(cat) AS cat FROM d WHERE rn <= 2 GROUP BY company_id, skey
    HAVING count(*) = 2 AND count(DISTINCT cat) = 1
  ), agg AS (
    SELECT skey, cat, count(*) AS n, sum(count(*)) OVER (PARTITION BY skey) AS total,
           row_number() OVER (PARTITION BY skey ORDER BY count(*) DESC, cat) AS pos
    FROM r GROUP BY skey, cat
  ), best AS (
    SELECT skey, cat, n FROM agg WHERE pos = 1 AND n >= p_min_companies AND n * 3 >= total * 2
  ), del AS (
    DELETE FROM public.miska_learned_patterns p WHERE p.kind = 'category' AND NOT EXISTS (SELECT 1 FROM best b WHERE b.skey = p.pattern_key)
  )
  INSERT INTO public.miska_learned_patterns (kind, pattern_key, value, companies, updated_at)
  SELECT 'category', skey, cat, n, now() FROM best
  ON CONFLICT (kind, pattern_key) DO UPDATE SET value = EXCLUDED.value, companies = EXCLUDED.companies, updated_at = now();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;


--
-- Name: next_invoice_number(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.next_invoice_number(p_company_id text, p_series text, p_period text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE n integer;
BEGIN
  INSERT INTO public.invoice_counters AS c (company_id, series, period, last_number, updated_at)
  VALUES (p_company_id, p_series, p_period, 1, now())
  ON CONFLICT (company_id, series, period)
  DO UPDATE SET last_number = c.last_number + 1, updated_at = now()
  RETURNING last_number INTO n;
  RETURN n;
END
$$;


--
-- Name: office_document_counters(text[], date, date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date) RETURNS TABLE(company_id text, counter text, n bigint)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  WITH ym AS (
    SELECT to_char(d_from, 'YYYY-MM') AS m, extract(year FROM d_from)::int AS y, extract(month FROM d_from)::int AS mm
  ),
  own_sales AS (
    SELECT s.company_id, s.kind, s.ksef_number
    FROM sales_invoices s
    WHERE s.company_id = ANY(company_ids) AND s.issue_date BETWEEN d_from AND d_to
      AND coalesce(s.status, '') NOT IN ('draft', 'cancelled')
      AND upper(coalesce(s.kind, '')) NOT IN ('PROFORMA', 'PRO')
  ),
  ksef AS (
    SELECT k.company_id, k.subject_type, k.invoice_type, k.ksef_number
    FROM ksef_imported_invoices k
    WHERE k.company_id = ANY(company_ids) AND k.issue_date BETWEEN d_from AND d_to
  ),
  ksef_sales AS (
    SELECT k.* FROM ksef k
    WHERE k.subject_type = 'Subject1'
      AND NOT EXISTS (SELECT 1 FROM own_sales o WHERE o.company_id = k.company_id AND o.ksef_number IS NOT NULL AND o.ksef_number = k.ksef_number)
  ),
  paper_costs AS (
    SELECT d.company_id FROM documents d
    WHERE d.company_id = ANY(company_ids) AND d.document_type = 'cost_invoice' AND d.ksef_invoice_id IS NULL
      AND d.duplicate_of IS NULL AND d.superseded_at IS NULL
      AND coalesce(d.doc_date, d.ai_issue_date, d.created_at::date) BETWEEN d_from AND d_to
  )
  SELECT company_id, 'sales', count(*) FROM (
    SELECT company_id FROM own_sales UNION ALL SELECT company_id FROM ksef_sales
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'purchases', count(*) FROM (
    SELECT company_id FROM ksef WHERE subject_type <> 'Subject1' UNION ALL SELECT company_id FROM paper_costs
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'corrections', count(*) FROM (
    SELECT company_id FROM own_sales WHERE upper(kind) = 'KOR'
    UNION ALL SELECT company_id FROM ksef WHERE upper(coalesce(invoice_type, '')) LIKE 'KOR%'
      AND (subject_type <> 'Subject1' OR NOT EXISTS (SELECT 1 FROM own_sales o WHERE o.company_id = ksef.company_id AND o.ksef_number = ksef.ksef_number))
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'other_docs', count(*) FROM documents d
  WHERE d.company_id = ANY(company_ids) AND d.document_type NOT IN ('cost_invoice', 'sales_invoice')
    AND d.duplicate_of IS NULL AND d.superseded_at IS NULL
    AND coalesce(d.doc_date, d.created_at::date) BETWEEN d_from AND d_to
  GROUP BY 1
  UNION ALL
  SELECT company_id, 'book_entries', count(*) FROM (
    SELECT company_id FROM kpir_entries WHERE company_id = ANY(company_ids) AND entry_date BETWEEN d_from AND d_to
    UNION ALL
    SELECT company_id FROM gl_entries WHERE company_id = ANY(company_ids) AND coalesce(booking_date, doc_date) BETWEEN d_from AND d_to
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'bank', count(*) FROM bank_transactions
  WHERE company_id = ANY(company_ids) AND booking_date BETWEEN d_from AND d_to GROUP BY 1
  UNION ALL
  SELECT company_id, 'cash_reports', count(*) FROM cash_register_reports
  WHERE company_id = ANY(company_ids) AND coalesce(date_from, (period_month || '-01')::date) BETWEEN d_from AND d_to GROUP BY 1
  UNION ALL
  SELECT company_id, 'payroll_lists', count(*) FROM payroll_lists
  WHERE company_id = ANY(company_ids) AND coalesce(pay_period_start, payment_date) BETWEEN d_from AND d_to GROUP BY 1
  UNION ALL
  SELECT company_id, 'employees', count(*) FROM employees
  WHERE company_id = ANY(company_ids) AND coalesce(status, 'active') = 'active' AND (hire_date IS NULL OR hire_date <= d_to) GROUP BY 1
  UNION ALL
  SELECT company_id, 'contractors', count(*) FROM attendance_workers
  WHERE company_id = ANY(company_ids) AND archived_at IS NULL AND coalesce(active, true)
    AND (contract_start IS NULL OR contract_start <= d_to) AND (contract_end IS NULL OR contract_end >= d_from) GROUP BY 1
  UNION ALL
  SELECT company_id, 'zus_declarations', count(*) FROM (
    SELECT z.company_id FROM zus_declarations z, ym WHERE z.company_id = ANY(company_ids) AND z.period_year = ym.y AND z.period_month = ym.mm
    UNION ALL
    SELECT zm.company_id FROM zus_months zm, ym WHERE zm.company_id = ANY(company_ids) AND zm.month = ym.m AND zm.declared_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM zus_declarations z WHERE z.company_id = zm.company_id AND z.period_year = ym.y AND z.period_month = ym.mm)
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'zus_registrations', count(*) FROM zus_registrations
  WHERE company_id = ANY(company_ids) AND generated_at::date BETWEEN d_from AND d_to GROUP BY 1
  UNION ALL
  SELECT j.company_id, 'jpk', count(*) FROM jpk_files j, ym
  WHERE j.company_id = ANY(company_ids) AND j.year = ym.y AND j.month = ym.mm GROUP BY 1
  UNION ALL
  SELECT company_id, 'tax_declarations', count(*) FROM (
    SELECT company_id FROM pit_declarations WHERE company_id = ANY(company_ids) AND created_at::date BETWEEN d_from AND d_to
    UNION ALL
    SELECT company_id FROM tax_returns WHERE company_id = ANY(company_ids) AND coalesce(sent_at, created_at)::date BETWEEN d_from AND d_to
  ) x GROUP BY 1
  UNION ALL
  SELECT company_id, 'fixed_assets', count(*) FROM fixed_assets
  WHERE company_id = ANY(company_ids) AND (acquisition_date IS NULL OR acquisition_date <= d_to)
    AND (liquidation_date IS NULL OR liquidation_date >= d_from) GROUP BY 1
$$;


--
-- Name: office_time_auto_add(text, text, date, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) RETURNS integer
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  INSERT INTO public.office_time_auto (user_id, company_id, work_date, seconds, updated_at)
  VALUES (p_user, p_company, p_date, least(greatest(p_seconds, 0), 86400), now())
  ON CONFLICT (user_id, company_id, work_date)
  DO UPDATE SET seconds = least(public.office_time_auto.seconds + greatest(excluded.seconds, 0), 86400), updated_at = now()
  RETURNING seconds;
$$;


--
-- Name: office_year_revenue(text[], date, date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.office_year_revenue(company_ids text[], d_from date, d_to date) RETURNS TABLE(company_id text, sales_net numeric, cash_net numeric)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  WITH own_sales AS (
    SELECT s.company_id, s.ksef_number, coalesce(s.net_pln, s.net_total, 0) AS net
    FROM sales_invoices s
    WHERE s.company_id = ANY(company_ids) AND s.issue_date BETWEEN d_from AND d_to
      AND coalesce(s.status, '') NOT IN ('draft', 'cancelled')
      AND upper(coalesce(s.kind, '')) NOT IN ('PROFORMA', 'PRO')
  ),
  ksef_sales AS (
    SELECT k.company_id, coalesce(k.net_pln, k.net_amount, 0) AS net
    FROM ksef_imported_invoices k
    WHERE k.company_id = ANY(company_ids) AND k.issue_date BETWEEN d_from AND d_to
      AND k.subject_type = 'Subject1'
      AND coalesce(k.review_status, '') <> 'hidden'
      AND NOT EXISTS (SELECT 1 FROM own_sales o WHERE o.company_id = k.company_id AND o.ksef_number IS NOT NULL AND o.ksef_number = k.ksef_number)
  ),
  sales AS (
    SELECT company_id, sum(net) AS net FROM (
      SELECT company_id, net FROM own_sales UNION ALL SELECT company_id, net FROM ksef_sales
    ) x GROUP BY 1
  ),
  cash AS (
    SELECT c.company_id, sum(coalesce(c.net_total, 0)) AS net
    FROM cash_register_reports c
    WHERE c.company_id = ANY(company_ids)
      AND c.period_month BETWEEN to_char(d_from, 'YYYY-MM') AND to_char(d_to, 'YYYY-MM')
    GROUP BY 1
  )
  SELECT id, coalesce(s.net, 0), coalesce(c.net, 0)
  FROM unnest(company_ids) AS id
  LEFT JOIN sales s ON s.company_id = id
  LEFT JOIN cash c ON c.company_id = id
$$;


--
-- Name: record_file_transfer(text, text, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.record_file_transfer(p_company text, p_kind text, p_bytes bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  m date := date_trunc('month', now() at time zone 'Europe/Kyiv')::date;
  is_orig boolean := p_kind = 'original';
begin
  if p_company is null or coalesce(p_bytes, 0) <= 0 or p_kind not in ('original', 'preview') then
    return;
  end if;
  insert into public.company_file_transfer as t (company_id, month, original_bytes, original_count, preview_bytes, preview_count)
  values (
    p_company, m,
    case when is_orig then p_bytes else 0 end, case when is_orig then 1 else 0 end,
    case when is_orig then 0 else p_bytes end, case when is_orig then 0 else 1 end
  )
  on conflict (company_id, month) do update set
    original_bytes = t.original_bytes + excluded.original_bytes,
    original_count = t.original_count + excluded.original_count,
    preview_bytes = t.preview_bytes + excluded.preview_bytes,
    preview_count = t.preview_count + excluded.preview_count,
    updated_at = now();
end;
$$;


--
-- Name: update_system_settings_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_system_settings_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$;


--
-- Name: update_updated_at_column(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_updated_at_column() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;


--
-- Name: user_action_add(date, text, text, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer) RETURNS void
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  INSERT INTO public.user_action_daily (day, user_id, company_id, path, action, clicks, last_at)
  VALUES (p_day, p_user, p_company, p_path, p_action, greatest(p_clicks, 0), now())
  ON CONFLICT (day, user_id, (coalesce(company_id, '')), path, action)
  DO UPDATE SET clicks = public.user_action_daily.clicks + excluded.clicks, last_at = now();
$$;


--
-- Name: user_activity_add(date, text, text, text, text, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) RETURNS void
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  INSERT INTO public.user_activity_daily (day, user_id, company_id, path, tab, visits, seconds, last_at)
  VALUES (p_day, p_user, p_company, p_path, coalesce(p_tab, ''), greatest(p_visits, 0), greatest(p_seconds, 0), now())
  ON CONFLICT (day, user_id, (coalesce(company_id, '')), path, tab)
  DO UPDATE SET visits = public.user_activity_daily.visits + excluded.visits,
                seconds = public.user_activity_daily.seconds + excluded.seconds,
                last_at = now();
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: value_survey; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.value_survey (
    user_id text NOT NULL,
    company_id text,
    mode text DEFAULT 'demo'::text NOT NULL,
    active_seconds integer DEFAULT 0 NOT NULL,
    next_show_seconds integer DEFAULT 18000 NOT NULL,
    last_ping_at timestamp with time zone,
    first_shown_at timestamp with time zone,
    dismiss_count integer DEFAULT 0 NOT NULL,
    completed_at timestamp with time zone,
    overall_score smallint,
    module_scores jsonb DEFAULT '{}'::jsonb NOT NULL,
    valuable_features text[] DEFAULT '{}'::text[] NOT NULL,
    valuable_other text,
    price_app numeric(12,2),
    price_with_accounting numeric(12,2),
    currency text DEFAULT 'UAH'::text NOT NULL,
    missing text,
    dream_feature text,
    industry_key text,
    industry_source text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT value_survey_industry_source_check CHECK (((industry_source IS NULL) OR (industry_source = ANY (ARRAY['pkd'::text, 'answer'::text])))),
    CONSTRAINT value_survey_mode_check CHECK ((mode = ANY (ARRAY['demo'::text, 'test'::text]))),
    CONSTRAINT value_survey_overall_score_check CHECK (((overall_score >= 1) AND (overall_score <= 10))),
    CONSTRAINT value_survey_price_app_check CHECK (((price_app IS NULL) OR (price_app >= (0)::numeric))),
    CONSTRAINT value_survey_price_with_accounting_check CHECK (((price_with_accounting IS NULL) OR (price_with_accounting >= (0)::numeric)))
);


--
-- Name: value_survey_add_seconds(text, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.value_survey_add_seconds(p_user text, p_company text, p_mode text, p_seconds integer) RETURNS public.value_survey
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  insert into public.value_survey (user_id, company_id, mode, active_seconds, last_ping_at)
  values (p_user, p_company, p_mode, greatest(p_seconds, 0), now())
  on conflict (user_id) do update
    set active_seconds = case when public.value_survey.completed_at is null
                              then public.value_survey.active_seconds + greatest(excluded.active_seconds, 0)
                              else public.value_survey.active_seconds end,
        company_id = coalesce(excluded.company_id, public.value_survey.company_id),
        mode = excluded.mode,
        last_ping_at = now(),
        updated_at = now()
  returning *;
$$;


--
-- Name: whatsapp_pending_cleanup_document(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.whatsapp_pending_cleanup_document() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  delete from public.whatsapp_pending_invoices where invoice_id = old.id and kind = 'company_move';
  return old;
end $$;


--
-- Name: whatsapp_pending_cleanup_sales_invoice(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.whatsapp_pending_cleanup_sales_invoice() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  delete from public.whatsapp_pending_invoices where invoice_id = old.id and kind <> 'company_move';
  return old;
end $$;


--
-- Name: _tmp_ddl; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public._tmp_ddl (
    id integer NOT NULL,
    body text
);


--
-- Name: absences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.absences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    employee_id uuid NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    days_count numeric(5,1) DEFAULT 0 NOT NULL,
    absence_type text DEFAULT 'vacation'::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    reason text,
    notes text,
    approved_by text,
    approved_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    zla_number text,
    zla_letter text,
    sick_cause text,
    rsa_code text,
    pay_rate numeric(5,2),
    benefit_base numeric(12,2),
    amount numeric(12,2),
    paid_by text,
    paid_on date,
    CONSTRAINT absences_absence_type_check CHECK ((absence_type = ANY (ARRAY['vacation'::text, 'sick_leave'::text, 'unpaid'::text, 'parental'::text, 'sabbatical'::text, 'other'::text, 'unexcused'::text, 'excused_unpaid'::text, 'maternity'::text, 'paternity'::text, 'care'::text, 'childcare_leave'::text]))),
    CONSTRAINT absences_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))
);


--
-- Name: accountant_referral_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accountant_referral_codes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    accountant_user_id text NOT NULL,
    code text NOT NULL,
    name text,
    is_active boolean DEFAULT true,
    uses_count integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    expires_at timestamp with time zone
);


--
-- Name: accounting_notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accounting_notes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    number text NOT NULL,
    issue_date date NOT NULL,
    due_date date,
    place text,
    counterparty_name text NOT NULL,
    counterparty_nip text,
    counterparty_address text,
    counterparty_email text,
    reason text DEFAULT 'other'::text NOT NULL,
    title text NOT NULL,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    total numeric(14,2) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    related_document text,
    bank_account text,
    notes text,
    status text DEFAULT 'issued'::text NOT NULL,
    paid_at date,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT accounting_notes_kind_check CHECK ((kind = ANY (ARRAY['debit'::text, 'credit'::text]))),
    CONSTRAINT accounting_notes_status_check CHECK ((status = ANY (ARRAY['issued'::text, 'paid'::text, 'cancelled'::text])))
);


--
-- Name: accounting_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accounting_profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    taxation_form character varying(50) DEFAULT 'not_set'::character varying,
    vat_status character varying(50) DEFAULT 'no_vat'::character varying,
    business_type character varying(50) DEFAULT 'services'::character varying,
    has_leasing boolean DEFAULT false,
    has_car boolean DEFAULT false,
    has_company_phone boolean DEFAULT false,
    has_foreign_subscriptions boolean DEFAULT false,
    has_insurance_policies boolean DEFAULT false,
    accountant_notes text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT accounting_profiles_business_type_check CHECK (((business_type)::text = ANY (ARRAY[('services'::character varying)::text, ('trade'::character varying)::text, ('mixed'::character varying)::text, ('other'::character varying)::text]))),
    CONSTRAINT accounting_profiles_taxation_form_check CHECK (((taxation_form)::text = ANY (ARRAY['ryczalt'::text, 'kpir'::text, 'karta_podatkowa'::text, 'other'::text, 'not_set'::text, 'skala'::text, 'liniowy'::text, 'cit_19'::text, 'cit_9'::text, 'estonski_cit'::text]))),
    CONSTRAINT accounting_profiles_vat_status_check CHECK (((vat_status)::text = ANY (ARRAY[('no_vat'::character varying)::text, ('vat_active'::character varying)::text, ('vat_exempt'::character varying)::text])))
);


--
-- Name: activity_tab_catalog; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.activity_tab_catalog (
    path text NOT NULL,
    tab text NOT NULL,
    first_seen timestamp with time zone DEFAULT now() NOT NULL,
    last_seen timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ai_answer_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_answer_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    answer_id uuid NOT NULL,
    company_id text,
    category text,
    reviewer_id text,
    reviewer_name text,
    previous_status text,
    status text NOT NULL,
    corrected_answer text,
    error_reason text,
    error_note text,
    sent_to_client boolean DEFAULT false NOT NULL,
    proposed_knowledge boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_answer_reviews_status_check CHECK ((status = ANY (ARRAY['correct'::text, 'partial'::text, 'incorrect'::text])))
);


--
-- Name: ai_assistant_answers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_assistant_answers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id text,
    role text,
    question text NOT NULL,
    answer text,
    model text,
    flagged boolean DEFAULT false NOT NULL,
    flag_reason text,
    flag_detail text,
    rating smallint,
    comment text,
    rated_at timestamp with time zone,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    channel text,
    phone text,
    escalated_at timestamp with time zone,
    admin_reply text,
    admin_replied_at timestamp with time zone,
    admin_replied_by text,
    reply_delivery jsonb,
    topic text,
    proposal text,
    forwarded_at timestamp with time zone,
    accountant_reply text,
    accountant_replied_at timestamp with time zone,
    accountant_replied_by text,
    proposal_verdict text,
    accountant_delivery jsonb,
    ai_notice boolean DEFAULT false NOT NULL,
    rating_source text,
    answer_source text,
    category text,
    verification_status text DEFAULT 'pending'::text NOT NULL,
    verified_at timestamp with time zone,
    verified_by text,
    corrected_answer text,
    error_reason text,
    error_note text,
    knowledge_state text,
    CONSTRAINT ai_answers_answer_source_chk CHECK (((answer_source IS NULL) OR (answer_source = ANY (ARRAY['code'::text, 'model'::text])))),
    CONSTRAINT ai_answers_knowledge_state_chk CHECK (((knowledge_state IS NULL) OR (knowledge_state = ANY (ARRAY['proposed'::text, 'published'::text, 'rejected'::text])))),
    CONSTRAINT ai_answers_verification_status_chk CHECK ((verification_status = ANY (ARRAY['pending'::text, 'correct'::text, 'partial'::text, 'incorrect'::text, 'forwarded'::text]))),
    CONSTRAINT ai_assistant_answers_admin_reply_check CHECK (((admin_reply IS NULL) OR (char_length(admin_reply) <= 4000))),
    CONSTRAINT ai_assistant_answers_answer_check CHECK (((answer IS NULL) OR (char_length(answer) <= 20000))),
    CONSTRAINT ai_assistant_answers_comment_check CHECK (((comment IS NULL) OR (char_length(comment) <= 2000))),
    CONSTRAINT ai_assistant_answers_flag_detail_check CHECK (((flag_detail IS NULL) OR (char_length(flag_detail) <= 1000))),
    CONSTRAINT ai_assistant_answers_flag_reason_check CHECK (((flag_reason IS NULL) OR (flag_reason = ANY (ARRAY['no_data'::text, 'unknown'::text, 'error'::text])))),
    CONSTRAINT ai_assistant_answers_proposal_verdict_check CHECK ((proposal_verdict = ANY (ARRAY['accepted'::text, 'edited'::text, 'rejected'::text]))),
    CONSTRAINT ai_assistant_answers_question_check CHECK ((char_length(question) <= 4000)),
    CONSTRAINT ai_assistant_answers_rating_check CHECK (((rating IS NULL) OR (rating = ANY (ARRAY['-1'::integer, 1]))))
);


--
-- Name: ai_assistant_usage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_assistant_usage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id text NOT NULL,
    role text,
    model text,
    input_tokens integer,
    output_tokens integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    channel text
);


--
-- Name: ai_document_analysis; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_document_analysis (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    whatsapp_message_id uuid,
    document_id uuid,
    analysis_type text,
    document_class text,
    confidence numeric(5,4),
    extracted_data jsonb,
    ocr_text text,
    processing_status text DEFAULT 'pending'::text,
    error_message text,
    created_at timestamp with time zone DEFAULT now(),
    completed_at timestamp with time zone,
    CONSTRAINT ai_document_analysis_analysis_type_check CHECK ((analysis_type = ANY (ARRAY['classification'::text, 'extraction'::text, 'ocr'::text]))),
    CONSTRAINT ai_document_analysis_document_class_check CHECK ((document_class = ANY (ARRAY['invoice'::text, 'receipt'::text, 'contract'::text, 'bank_statement'::text, 'payroll'::text, 'other'::text]))),
    CONSTRAINT ai_document_analysis_processing_status_check CHECK ((processing_status = ANY (ARRAY['pending'::text, 'processing'::text, 'completed'::text, 'failed'::text])))
);


--
-- Name: ai_intent_patterns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_intent_patterns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    intent_key text NOT NULL,
    name text NOT NULL,
    description text,
    keywords jsonb DEFAULT '[]'::jsonb,
    example_phrases jsonb DEFAULT '[]'::jsonb,
    action_key text,
    answer_template text,
    min_confidence integer DEFAULT 60,
    requires_accountant_approval boolean DEFAULT false,
    priority integer DEFAULT 0,
    is_active boolean DEFAULT true,
    usage_count integer DEFAULT 0,
    avg_confidence numeric(5,2) DEFAULT 0,
    success_rate numeric(5,2) DEFAULT 0,
    wrong_classification_count integer DEFAULT 0,
    last_used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: ai_interactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_interactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text,
    customer_user_id text,
    accountant_user_id text,
    conversation_id uuid,
    message_id uuid,
    customer_message text NOT NULL,
    detected_intent text,
    confidence numeric(5,2) DEFAULT 0,
    ai_draft_answer text,
    final_answer_sent text,
    answer_source text,
    status text DEFAULT 'draft_generated'::text NOT NULL,
    accountant_feedback text,
    accountant_feedback_note text,
    client_feedback text,
    response_time_ms integer,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: ai_phrase_stats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_phrase_stats (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    phrase text NOT NULL,
    normalized_phrase text NOT NULL,
    count integer DEFAULT 1,
    company_count integer DEFAULT 1,
    user_count integer DEFAULT 1,
    related_intents jsonb DEFAULT '[]'::jsonb,
    trend text DEFAULT 'stable'::text,
    last_used_at timestamp with time zone DEFAULT now(),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: ai_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_settings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    key text NOT NULL,
    value text NOT NULL,
    description text,
    updated_at timestamp with time zone DEFAULT now(),
    updated_by text
);


--
-- Name: ai_suggestions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_suggestions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id uuid,
    suggestion_type text NOT NULL,
    module text NOT NULL,
    description text NOT NULL,
    source_id text,
    status text DEFAULT 'pending'::text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb,
    review_notes text,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    applied_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT ai_suggestions_module_check CHECK ((module = ANY (ARRAY['invoices'::text, 'documents'::text, 'ocr'::text, 'ksef'::text, 'accounting'::text, 'payments'::text, 'ai_center'::text, 'quality'::text]))),
    CONSTRAINT ai_suggestions_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'applied'::text]))),
    CONSTRAINT ai_suggestions_suggestion_type_check CHECK ((suggestion_type = ANY (ARRAY['invoice'::text, 'document'::text, 'ocr'::text, 'ksef'::text, 'month_assignment'::text, 'cost_classification'::text, 'ai_response'::text, 'missing_detection'::text])))
);


--
-- Name: ai_token_usage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_token_usage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text,
    user_id text,
    source text NOT NULL,
    model text,
    input_tokens integer,
    output_tokens integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: aml_client_cards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.aml_client_cards (
    company_id text NOT NULL,
    office_key text,
    client_type text DEFAULT 'company'::text NOT NULL,
    identified_at date,
    identified_by text,
    identification_method text,
    relationship_purpose text,
    relationship_start date,
    relationship_end date,
    registry_checked_at date,
    registry_discrepancy boolean DEFAULT false NOT NULL,
    registry_note text,
    pep_checked_at date,
    pep_found boolean DEFAULT false NOT NULL,
    sanctions_checked_at date,
    sanctions_found boolean DEFAULT false NOT NULL,
    risk_answers jsonb DEFAULT '{}'::jsonb NOT NULL,
    risk_level text,
    risk_override text,
    risk_override_reason text,
    last_review_at date,
    next_review_at date,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text,
    CONSTRAINT aml_client_cards_client_type_check CHECK ((client_type = ANY (ARRAY['company'::text, 'person'::text]))),
    CONSTRAINT aml_client_cards_identification_method_check CHECK ((identification_method = ANY (ARRAY['in_person'::text, 'remote_esign'::text, 'remote_other'::text]))),
    CONSTRAINT aml_client_cards_risk_level_check CHECK ((risk_level = ANY (ARRAY['low'::text, 'standard'::text, 'high'::text]))),
    CONSTRAINT aml_client_cards_risk_override_check CHECK ((risk_override = ANY (ARRAY['low'::text, 'standard'::text, 'high'::text])))
);


--
-- Name: aml_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.aml_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    office_key text,
    company_id text,
    action text NOT NULL,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    user_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: aml_office_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.aml_office_settings (
    office_key text NOT NULL,
    responsible_name text,
    responsible_role text,
    procedure_adopted_at date,
    procedure_reviewed_at date,
    risk_assessment_at date,
    whistleblowing boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text
);


--
-- Name: aml_persons; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.aml_persons (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    role text NOT NULL,
    full_name text NOT NULL,
    birth_date date,
    citizenship text,
    id_number text,
    id_document text,
    share_percent numeric(6,2),
    control_type text,
    pep boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT aml_persons_role_check CHECK ((role = ANY (ARRAY['representative'::text, 'beneficial_owner'::text, 'client'::text])))
);


--
-- Name: aml_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.aml_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    office_key text NOT NULL,
    company_id text,
    company_name text,
    item_key text,
    tx_date date,
    amount numeric(14,2),
    currency text,
    description text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    decision_reason text,
    sent_at date,
    reference_no text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT aml_reports_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'sent'::text, 'not_sent'::text])))
);


--
-- Name: aml_trainings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.aml_trainings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    office_key text NOT NULL,
    person_name text NOT NULL,
    trained_at date NOT NULL,
    topic text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: aml_tx_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.aml_tx_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    item_key text NOT NULL,
    decision text NOT NULL,
    note text,
    reviewed_by text,
    reviewed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT aml_tx_reviews_decision_check CHECK ((decision = ANY (ARRAY['ok'::text, 'suspicious'::text])))
);


--
-- Name: api_rate_hits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_rate_hits (
    id bigint NOT NULL,
    bucket text NOT NULL,
    key_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: api_rate_hits_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.api_rate_hits_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: api_rate_hits_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.api_rate_hits_id_seq OWNED BY public.api_rate_hits.id;


--
-- Name: approval_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.approval_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    target_type text NOT NULL,
    target_id uuid NOT NULL,
    path_id uuid,
    step integer,
    action text NOT NULL,
    user_id text,
    user_name text,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT approval_events_action_check CHECK ((action = ANY (ARRAY['started'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text]))),
    CONSTRAINT approval_events_target_type_check CHECK ((target_type = ANY (ARRAY['ksef'::text, 'sale'::text])))
);


--
-- Name: approval_paths; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.approval_paths (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    name text NOT NULL,
    min_amount numeric,
    max_amount numeric,
    category_id uuid,
    steps jsonb DEFAULT '[]'::jsonb NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT approval_paths_kind_check CHECK ((kind = ANY (ARRAY['purchase'::text, 'sale'::text])))
);


--
-- Name: archived_invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.archived_invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text DEFAULT 'sale'::text NOT NULL,
    invoice_type text DEFAULT 'VAT'::text NOT NULL,
    number text NOT NULL,
    issue_date date NOT NULL,
    sale_date date,
    due_date date,
    counterparty_name text,
    counterparty_nip text,
    counterparty_address text,
    net_amount numeric(14,2) DEFAULT 0 NOT NULL,
    vat_amount numeric(14,2) DEFAULT 0 NOT NULL,
    gross_amount numeric(14,2) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    corrected_number text,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    source_format text NOT NULL,
    file_name text,
    batch_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    ksef_number text,
    notes text,
    payment_status text,
    paid_amount numeric(14,2) DEFAULT 0 NOT NULL,
    paid_at date,
    retention_amount numeric(14,2) DEFAULT 0 NOT NULL,
    retention_due_date date,
    retention_released_at date,
    offset_amount numeric(15,2) DEFAULT 0 NOT NULL,
    CONSTRAINT archived_invoices_kind_check CHECK ((kind = ANY (ARRAY['sale'::text, 'purchase'::text])))
);


--
-- Name: attendance_months; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_months (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    period text NOT NULL,
    issue_date date,
    place text,
    employer_name text,
    employer_address text,
    first_number integer DEFAULT 1 NOT NULL,
    rows jsonb DEFAULT '[]'::jsonb NOT NULL,
    source_text text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT attendance_months_first_number_check CHECK ((first_number >= 1)),
    CONSTRAINT attendance_months_period_check CHECK ((period ~ '^\d{4}-(0[1-9]|1[0-2])$'::text))
);


--
-- Name: attendance_worker_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_worker_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    worker_id uuid NOT NULL,
    name text NOT NULL,
    kind text DEFAULT 'other'::text NOT NULL,
    storage_path text NOT NULL,
    mime_type text,
    size_bytes bigint,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    signed boolean DEFAULT false NOT NULL,
    ai_summary text,
    ai_actions jsonb,
    ai_deadline date,
    important boolean DEFAULT false NOT NULL,
    handled_at timestamp with time zone,
    handled_by uuid,
    e_signatures smallint,
    signed_from_id uuid,
    share_token text,
    share_expires_at timestamp with time zone,
    title text,
    doc_number text,
    issued_on date,
    valid_until date,
    expiry_reminder_month_sent_at timestamp with time zone,
    expiry_reminder_week_sent_at timestamp with time zone,
    replaced_by uuid,
    notes text,
    review_status text DEFAULT 'approved'::text NOT NULL,
    reviewed_by text,
    reviewed_at timestamp with time zone,
    ai_proposal jsonb,
    source text,
    expiry_reminder_2w_sent_at timestamp with time zone,
    CONSTRAINT attendance_worker_documents_e_signatures_check CHECK (((e_signatures IS NULL) OR ((e_signatures >= 1) AND (e_signatures <= 9)))),
    CONSTRAINT attendance_worker_documents_kind_check CHECK ((kind = ANY (ARRAY['contract'::text, 'annex'::text, 'pit2'::text, 'statement'::text, 'id'::text, 'medical'::text, 'garnishment'::text, 'sick_leave'::text, 'termination'::text, 'work_certificate'::text, 'training'::text, 'leave_request'::text, 'other'::text, 'height_work'::text, 'psychotech'::text, 'sanitary'::text, 'license'::text, 'certificate'::text, 'diploma'::text, 'residence_card'::text, 'work_permit'::text, 'passport'::text, 'required_other'::text, 'udt_operator'::text, 'sep'::text, 'driving_license'::text, 'operator_authorization'::text]))),
    CONSTRAINT attendance_worker_documents_review_status_check CHECK ((review_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);


--
-- Name: attendance_workers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_workers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    pesel text,
    birth_date date,
    birth_place text,
    father_name text,
    mother_name text,
    address text,
    "position" text,
    contract_number text,
    contract_date date,
    contract_start date,
    contract_end date,
    hourly_rate numeric(10,2) DEFAULT 31.40 NOT NULL,
    pit2 boolean DEFAULT true NOT NULL,
    sickness_insurance boolean DEFAULT false NOT NULL,
    student boolean DEFAULT false NOT NULL,
    default_hours numeric(6,2),
    active boolean DEFAULT true NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    contract_reminder_month_sent_at timestamp with time zone,
    contract_reminder_week_sent_at timestamp with time zone,
    contract_type text DEFAULT 'civil_law'::text NOT NULL,
    medical_exam_date date,
    medical_exam_valid_until date,
    medical_reminder_month_sent_at timestamp with time zone,
    medical_reminder_week_sent_at timestamp with time zone,
    contract_sign_status text,
    contract_sign_since timestamp with time zone,
    contract_sign_reminder_sent_at timestamp with time zone,
    citizenship text,
    stay_basis text,
    stay_valid_until date,
    work_basis text,
    work_valid_until date,
    legal_reminder_month_sent_at timestamp with time zone,
    legal_reminder_week_sent_at timestamp with time zone,
    phone text,
    archived_at timestamp with time zone,
    zus_pension_right text,
    zus_disability text,
    fp_relief text,
    fp_relief_until date,
    other_title boolean DEFAULT false NOT NULL,
    id_doc_type text,
    id_doc_number text,
    medical_reminder_2w_sent_at timestamp with time zone,
    legal_reminder_2w_sent_at timestamp with time zone,
    nip text,
    bank_account text,
    CONSTRAINT attendance_workers_contract_sign_status_check CHECK (((contract_sign_status IS NULL) OR (contract_sign_status = ANY (ARRAY['to_sign'::text, 'signed'::text, 'scanned'::text])))),
    CONSTRAINT attendance_workers_contract_type_check CHECK ((contract_type = ANY (ARRAY['employment_contract'::text, 'civil_law'::text, 'task_order'::text, 'b2b'::text]))),
    CONSTRAINT attendance_workers_hourly_rate_check CHECK ((hourly_rate >= (0)::numeric))
);


--
-- Name: auth_email_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_email_codes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    purpose text NOT NULL,
    email_hash text NOT NULL,
    ip_hash text NOT NULL,
    code_hash text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT auth_email_codes_purpose_check CHECK ((purpose = ANY (ARRAY['register'::text, 'reset'::text])))
);


--
-- Name: auth_login_failures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_login_failures (
    id bigint NOT NULL,
    email_hash text NOT NULL,
    ip_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: auth_login_failures_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.auth_login_failures_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: auth_login_failures_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.auth_login_failures_id_seq OWNED BY public.auth_login_failures.id;


--
-- Name: authority_inspections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.authority_inspections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    authority text,
    period_from date NOT NULL,
    period_to date NOT NULL,
    status text DEFAULT 'preparing'::text NOT NULL,
    deadline date,
    notice_document_id uuid,
    notice_summary text,
    extra_items jsonb DEFAULT '[]'::jsonb NOT NULL,
    item_state jsonb DEFAULT '{}'::jsonb NOT NULL,
    source text DEFAULT 'form'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT authority_inspections_authority_check CHECK (((authority IS NULL) OR (char_length(authority) <= 200))),
    CONSTRAINT authority_inspections_check CHECK ((period_to >= period_from)),
    CONSTRAINT authority_inspections_kind_check CHECK (((char_length(kind) >= 1) AND (char_length(kind) <= 40))),
    CONSTRAINT authority_inspections_notice_summary_check CHECK (((notice_summary IS NULL) OR (char_length(notice_summary) <= 2000))),
    CONSTRAINT authority_inspections_source_check CHECK ((source = ANY (ARRAY['form'::text, 'notice'::text, 'miska'::text]))),
    CONSTRAINT authority_inspections_status_check CHECK ((status = ANY (ARRAY['preparing'::text, 'ready'::text, 'closed'::text]))),
    CONSTRAINT authority_inspections_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))
);


--
-- Name: bank_imports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bank_imports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    bank_account_id uuid,
    file_name text,
    format text NOT NULL,
    date_from date,
    date_to date,
    total_count integer DEFAULT 0 NOT NULL,
    new_count integer DEFAULT 0 NOT NULL,
    matched_count integer DEFAULT 0 NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    file_hash text,
    account_number text
);


--
-- Name: bank_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bank_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    import_id uuid,
    bank_account_id uuid,
    booking_date date NOT NULL,
    amount numeric(15,2) NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    counterparty_name text,
    counterparty_account text,
    title text,
    bank_ref text,
    dedupe_key text NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    matched_amount numeric(15,2) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    dedupe_key_v1 text,
    transfer_kind text,
    transfer_manual boolean DEFAULT false NOT NULL,
    counter_account_id uuid,
    paired_tx_id uuid,
    prepaid_account_id uuid,
    financing_id uuid,
    auto_matched_at timestamp with time zone,
    auto_match_blocked boolean DEFAULT false NOT NULL,
    CONSTRAINT bank_transactions_status_check CHECK ((status = ANY (ARRAY['new'::text, 'matched'::text, 'ignored'::text]))),
    CONSTRAINT bank_transactions_transfer_kind_chk CHECK ((transfer_kind = ANY (ARRAY['own'::text, 'vat'::text, 'none'::text])))
);


--
-- Name: booking_appointments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_appointments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    service_id uuid,
    service_name text,
    resource_id uuid,
    contractor_key text,
    customer_name text,
    customer_phone text,
    customer_email text,
    channel text,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    block_until timestamp with time zone NOT NULL,
    status text DEFAULT 'confirmed'::text NOT NULL,
    source text DEFAULT 'app'::text NOT NULL,
    offer_id uuid,
    token text DEFAULT replace((gen_random_uuid())::text, '-'::text, ''::text) NOT NULL,
    notes text,
    cancel_reason text,
    cancelled_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT booking_appointments_channel_check CHECK ((channel = ANY (ARRAY['sms'::text, 'whatsapp'::text, 'email'::text]))),
    CONSTRAINT booking_appointments_check CHECK (((ends_at > starts_at) AND (block_until >= ends_at))),
    CONSTRAINT booking_appointments_source_check CHECK ((source = ANY (ARRAY['app'::text, 'link'::text, 'sms'::text, 'whatsapp'::text, 'email'::text, 'waitlist'::text]))),
    CONSTRAINT booking_appointments_status_check CHECK ((status = ANY (ARRAY['confirmed'::text, 'done'::text, 'cancelled'::text, 'no_show'::text])))
);


--
-- Name: booking_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    appointment_id uuid,
    offer_id uuid,
    direction text DEFAULT 'out'::text NOT NULL,
    kind text NOT NULL,
    channel text,
    to_address text,
    body text NOT NULL,
    status text NOT NULL,
    open_url text,
    dedupe_key text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT booking_messages_direction_check CHECK ((direction = ANY (ARRAY['out'::text, 'in'::text]))),
    CONSTRAINT booking_messages_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'manual'::text, 'failed'::text, 'received'::text, 'duplicate'::text])))
);


--
-- Name: booking_offers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_offers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    token text DEFAULT replace((gen_random_uuid())::text, '-'::text, ''::text) NOT NULL,
    contractor_key text,
    customer_name text,
    customer_phone text,
    customer_email text,
    channel text,
    service_id uuid,
    resource_id uuid,
    slots jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    appointment_id uuid,
    reschedule_of uuid,
    waitlist_id uuid,
    last_reply text,
    clarify_count integer DEFAULT 0 NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT booking_offers_channel_check CHECK ((channel = ANY (ARRAY['sms'::text, 'whatsapp'::text, 'email'::text]))),
    CONSTRAINT booking_offers_status_check CHECK ((status = ANY (ARRAY['open'::text, 'accepted'::text, 'declined'::text, 'expired'::text, 'cancelled'::text])))
);


--
-- Name: booking_resources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_resources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text DEFAULT 'employee'::text NOT NULL,
    name text NOT NULL,
    employee_id text,
    hours jsonb,
    active boolean DEFAULT true NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT booking_resources_kind_check CHECK ((kind = ANY (ARRAY['employee'::text, 'station'::text, 'device'::text])))
);


--
-- Name: booking_services; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_services (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    duration_min integer DEFAULT 30 NOT NULL,
    buffer_min integer DEFAULT 0 NOT NULL,
    price numeric(12,2),
    resource_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    active boolean DEFAULT true NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT booking_services_buffer_min_check CHECK (((buffer_min >= 0) AND (buffer_min <= 240))),
    CONSTRAINT booking_services_duration_min_check CHECK (((duration_min >= 5) AND (duration_min <= 720)))
);


--
-- Name: booking_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_settings (
    company_id text NOT NULL,
    hours jsonb DEFAULT '{"to": "17:00", "days": [1, 2, 3, 4, 5], "from": "08:00"}'::jsonb NOT NULL,
    step_min integer DEFAULT 15 NOT NULL,
    lead_min integer DEFAULT 60 NOT NULL,
    horizon_days integer DEFAULT 21 NOT NULL,
    offer_count integer DEFAULT 2 NOT NULL,
    offer_valid_hours integer DEFAULT 48 NOT NULL,
    reminder_hours integer[] DEFAULT '{24}'::integer[] NOT NULL,
    cancel_until_hours integer DEFAULT 2 NOT NULL,
    ai_replies boolean DEFAULT true NOT NULL,
    tire_resource_id uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT booking_settings_cancel_until_hours_check CHECK (((cancel_until_hours >= 0) AND (cancel_until_hours <= 168))),
    CONSTRAINT booking_settings_horizon_days_check CHECK (((horizon_days >= 1) AND (horizon_days <= 180))),
    CONSTRAINT booking_settings_lead_min_check CHECK (((lead_min >= 0) AND (lead_min <= 10080))),
    CONSTRAINT booking_settings_offer_count_check CHECK (((offer_count >= 1) AND (offer_count <= 5))),
    CONSTRAINT booking_settings_offer_valid_hours_check CHECK (((offer_valid_hours >= 1) AND (offer_valid_hours <= 336))),
    CONSTRAINT booking_settings_step_min_check CHECK (((step_min >= 5) AND (step_min <= 120)))
);


--
-- Name: booking_waitlist; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_waitlist (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    contractor_key text,
    customer_name text NOT NULL,
    customer_phone text,
    customer_email text,
    channel text,
    service_id uuid,
    resource_id uuid,
    date_from date NOT NULL,
    date_to date NOT NULL,
    notes text,
    status text DEFAULT 'waiting'::text NOT NULL,
    notified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT booking_waitlist_channel_check CHECK ((channel = ANY (ARRAY['sms'::text, 'whatsapp'::text, 'email'::text]))),
    CONSTRAINT booking_waitlist_status_check CHECK ((status = ANY (ARRAY['waiting'::text, 'offered'::text, 'booked'::text, 'removed'::text])))
);


--
-- Name: business_trip_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_trip_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    trip_id uuid NOT NULL,
    kind text DEFAULT 'other'::text NOT NULL,
    source text NOT NULL,
    purchase_id uuid,
    document_id uuid,
    label text,
    amount numeric(14,2) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    amount_base numeric(14,2) DEFAULT 0 NOT NULL,
    paid_by text DEFAULT 'employee'::text NOT NULL,
    nights integer,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT business_trip_items_check CHECK ((((source = 'purchase'::text) AND (purchase_id IS NOT NULL)) OR ((source = 'document'::text) AND (document_id IS NOT NULL)))),
    CONSTRAINT business_trip_items_kind_check CHECK ((kind = ANY (ARRAY['ticket'::text, 'hotel'::text, 'transport'::text, 'other'::text]))),
    CONSTRAINT business_trip_items_label_check CHECK (((label IS NULL) OR (char_length(label) <= 300))),
    CONSTRAINT business_trip_items_nights_check CHECK (((nights IS NULL) OR ((nights >= 0) AND (nights <= 366)))),
    CONSTRAINT business_trip_items_paid_by_check CHECK ((paid_by = ANY (ARRAY['employee'::text, 'company'::text]))),
    CONSTRAINT business_trip_items_source_check CHECK ((source = ANY (ARRAY['purchase'::text, 'document'::text])))
);


--
-- Name: business_trips; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_trips (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    employee_id uuid,
    person_name text NOT NULL,
    purpose text NOT NULL,
    destination text NOT NULL,
    country text DEFAULT 'UA'::text NOT NULL,
    start_at timestamp with time zone NOT NULL,
    end_at timestamp with time zone NOT NULL,
    transport text,
    meals jsonb DEFAULT '{}'::jsonb NOT NULL,
    costs jsonb DEFAULT '[]'::jsonb NOT NULL,
    advance numeric(14,2) DEFAULT 0 NOT NULL,
    result jsonb DEFAULT '{}'::jsonb NOT NULL,
    total numeric(14,2) DEFAULT 0 NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    paid_at date,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    worker_id uuid,
    CONSTRAINT business_trips_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'settled'::text, 'paid'::text])))
);


--
-- Name: calendar_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    provider text DEFAULT 'google'::text NOT NULL,
    email text,
    calendar_id text DEFAULT 'primary'::text NOT NULL,
    secret_sealed text,
    access_sealed text,
    token_expires_at timestamp with time zone,
    booking_company_id text,
    booking_auto boolean DEFAULT true NOT NULL,
    last_error text,
    last_used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT calendar_connections_provider_check CHECK ((provider = 'google'::text))
);


--
-- Name: calendar_imported_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_imported_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    connection_id uuid NOT NULL,
    source text NOT NULL,
    source_key text NOT NULL,
    google_event_id text,
    client_name text,
    title text,
    starts_at timestamp with time zone,
    status text DEFAULT 'active'::text NOT NULL,
    email_log_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT calendar_imported_events_status_check CHECK ((status = ANY (ARRAY['active'::text, 'cancelled'::text])))
);


--
-- Name: calendar_task_done; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_task_done (
    user_id text NOT NULL,
    key text NOT NULL,
    day date NOT NULL,
    done_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT calendar_task_done_key_check CHECK (((char_length(key) >= 1) AND (char_length(key) <= 200)))
);


--
-- Name: cash_register_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cash_register_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    report_type text DEFAULT 'monthly'::text NOT NULL,
    period_month text NOT NULL,
    date_from date NOT NULL,
    date_to date NOT NULL,
    report_number text,
    register_number text,
    receipts_count integer,
    net_total numeric(15,2) DEFAULT 0 NOT NULL,
    vat_total numeric(15,2) DEFAULT 0 NOT NULL,
    gross_total numeric(15,2) DEFAULT 0 NOT NULL,
    vat_breakdown jsonb DEFAULT '[]'::jsonb NOT NULL,
    cancelled_count integer,
    cancelled_total numeric(15,2),
    document_id uuid,
    status text DEFAULT 'ok'::text NOT NULL,
    verification_note text,
    source text DEFAULT 'manual'::text NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cash_register_reports_period_month_check CHECK ((period_month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT cash_register_reports_report_type_check CHECK ((report_type = ANY (ARRAY['monthly'::text, 'daily'::text, 'periodic'::text, 'summary'::text]))),
    CONSTRAINT cash_register_reports_source_check CHECK ((source = ANY (ARRAY['ai'::text, 'manual'::text, 'demo'::text]))),
    CONSTRAINT cash_register_reports_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'to_verify'::text])))
);


--
-- Name: checklist_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.checklist_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    checklist_id uuid NOT NULL,
    category character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    status character varying(50) DEFAULT 'expected'::character varying,
    auto_generated boolean DEFAULT false,
    document_id text,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT checklist_items_status_check CHECK (((status)::text = ANY (ARRAY[('expected'::character varying)::text, ('added'::character varying)::text, ('missing'::character varying)::text, ('not_applicable'::character varying)::text, ('to_clarify'::character varying)::text, ('approved'::character varying)::text])))
);


--
-- Name: cit_adjustments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cit_adjustments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    year integer NOT NULL,
    month integer NOT NULL,
    kind text NOT NULL,
    amount numeric(15,2) NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cit_adjustments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT cit_adjustments_kind_check CHECK ((kind = ANY (ARRAY['nkup'::text, 'npnp'::text, 'kup'::text, 'przychod'::text, 'darowizna'::text]))),
    CONSTRAINT cit_adjustments_month_check CHECK (((month >= 1) AND (month <= 12)))
);


--
-- Name: cit_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cit_settings (
    company_id text NOT NULL,
    year integer NOT NULL,
    rate numeric(5,2) DEFAULT 19 NOT NULL,
    method text DEFAULT 'monthly'::text NOT NULL,
    simplified_tax numeric(15,2),
    loss_deduction numeric(15,2) DEFAULT 0 NOT NULL,
    estonian boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cit_settings_method_check CHECK ((method = ANY (ARRAY['monthly'::text, 'quarterly'::text, 'simplified'::text]))),
    CONSTRAINT cit_settings_rate_check CHECK ((rate = ANY (ARRAY[(9)::numeric, (19)::numeric])))
);


--
-- Name: client_notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.client_notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id text,
    title text NOT NULL,
    body text NOT NULL,
    type text DEFAULT 'missing_documents'::text,
    status text DEFAULT 'unread'::text,
    metadata jsonb,
    notification_history_id uuid,
    created_at timestamp with time zone DEFAULT now(),
    read_at timestamp with time zone,
    assigned_to text,
    forwarded_to text,
    forwarded_by text,
    forwarded_at timestamp with time zone,
    CONSTRAINT client_notifications_status_check CHECK ((status = ANY (ARRAY['unread'::text, 'read'::text, 'resolved'::text]))),
    CONSTRAINT client_notifications_type_check CHECK ((type = ANY (ARRAY['missing_documents'::text, 'document_received'::text, 'reminder'::text, 'system'::text, 'retention_reminder'::text, 'bank_uncovered'::text, 'tax_due'::text, 'tax_missing_info'::text, 'policy_reminder'::text, 'payment_due'::text, 'contract_reminder'::text, 'medical_reminder'::text, 'site_protocol_submitted'::text])))
);


--
-- Name: comm_company_packages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.comm_company_packages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    package_id uuid,
    name text NOT NULL,
    channel text NOT NULL,
    category text,
    quantity integer NOT NULL,
    used integer DEFAULT 0 NOT NULL,
    price numeric(12,2) DEFAULT 0 NOT NULL,
    currency text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    purchased_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    source text DEFAULT 'balance'::text NOT NULL,
    created_by text,
    CONSTRAINT comm_company_packages_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'sms'::text]))),
    CONSTRAINT comm_company_packages_check CHECK ((used <= quantity)),
    CONSTRAINT comm_company_packages_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT comm_company_packages_source_check CHECK ((source = ANY (ARRAY['balance'::text, 'payment'::text, 'admin'::text]))),
    CONSTRAINT comm_company_packages_status_check CHECK ((status = ANY (ARRAY['active'::text, 'used'::text, 'expired'::text, 'cancelled'::text]))),
    CONSTRAINT comm_company_packages_used_check CHECK ((used >= 0))
);


--
-- Name: comm_ledger; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.comm_ledger (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    amount numeric(12,4) DEFAULT 0 NOT NULL,
    currency text NOT NULL,
    balance_after numeric(12,4),
    message_id uuid,
    package_id uuid,
    idempotency_key text NOT NULL,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT comm_ledger_kind_check CHECK ((kind = ANY (ARRAY['topup'::text, 'package_buy'::text, 'package_use'::text, 'package_return'::text, 'hold'::text, 'release'::text, 'charge_diff'::text, 'refund_diff'::text, 'number_fee'::text, 'plan_fee'::text, 'adjustment'::text])))
);


--
-- Name: comm_packages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.comm_packages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    channel text NOT NULL,
    category text,
    quantity integer NOT NULL,
    price numeric(12,2) NOT NULL,
    currency text NOT NULL,
    validity_days integer DEFAULT 365 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT comm_packages_category_check CHECK ((category = ANY (ARRAY['service'::text, 'utility'::text, 'marketing'::text, 'authentication'::text, 'sms'::text]))),
    CONSTRAINT comm_packages_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'sms'::text]))),
    CONSTRAINT comm_packages_price_check CHECK ((price >= (0)::numeric)),
    CONSTRAINT comm_packages_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT comm_packages_validity_days_check CHECK ((validity_days > 0))
);


--
-- Name: comm_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.comm_plans (
    code text NOT NULL,
    name text NOT NULL,
    description text,
    monthly_fee numeric(12,2) DEFAULT 0 NOT NULL,
    number_fee numeric(12,2) DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT comm_plans_code_check CHECK ((code = ANY (ARRAY['basic'::text, 'business'::text, 'business_plus'::text])))
);


--
-- Name: comm_rates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.comm_rates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan text DEFAULT '*'::text NOT NULL,
    channel text NOT NULL,
    country text DEFAULT '*'::text NOT NULL,
    category text NOT NULL,
    provider_cost numeric(12,5) DEFAULT 0 NOT NULL,
    cost_currency text DEFAULT 'USD'::text NOT NULL,
    client_price numeric(12,4),
    margin_pct numeric(7,2),
    valid_from date DEFAULT CURRENT_DATE NOT NULL,
    valid_to date,
    active boolean DEFAULT true NOT NULL,
    note text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT comm_rates_category_check CHECK ((category = ANY (ARRAY['service'::text, 'utility'::text, 'marketing'::text, 'authentication'::text, 'sms'::text]))),
    CONSTRAINT comm_rates_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'sms'::text]))),
    CONSTRAINT comm_rates_check CHECK (((client_price IS NOT NULL) OR (margin_pct IS NOT NULL))),
    CONSTRAINT comm_rates_plan_check CHECK ((plan = ANY (ARRAY['*'::text, 'basic'::text, 'business'::text, 'business_plus'::text])))
);


--
-- Name: comm_topup_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.comm_topup_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    package_id uuid,
    amount numeric(12,2) NOT NULL,
    currency text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    note text,
    requested_by text,
    requested_by_name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_by text,
    decided_at timestamp with time zone,
    CONSTRAINT comm_topup_requests_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT comm_topup_requests_kind_check CHECK ((kind = ANY (ARRAY['topup'::text, 'package'::text]))),
    CONSTRAINT comm_topup_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'cancelled'::text])))
);


--
-- Name: comm_wallets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.comm_wallets (
    company_id text NOT NULL,
    plan_code text,
    balance numeric(14,4) DEFAULT 0 NOT NULL,
    currency text NOT NULL,
    low_balance_threshold numeric(12,2) DEFAULT 0 NOT NULL,
    daily_limit numeric(12,2) DEFAULT 0 NOT NULL,
    monthly_limit numeric(12,2) DEFAULT 0 NOT NULL,
    hourly_messages integer DEFAULT 0 NOT NULL,
    daily_messages integer DEFAULT 0 NOT NULL,
    blocked boolean DEFAULT false NOT NULL,
    blocked_reason text,
    low_notified_at timestamp with time zone,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: companies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.companies (
    id text NOT NULL,
    name text NOT NULL,
    nip text,
    address text,
    city text,
    postal_code text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    regon text,
    krs text,
    street text,
    voivodeship text,
    tax_form text DEFAULT 'not_set'::text,
    vat_payer boolean DEFAULT true,
    status text DEFAULT 'active'::text,
    invoicing_mode text DEFAULT 'external'::text NOT NULL,
    invoicing_mode_changed_at timestamp with time zone,
    deleted_at timestamp with time zone,
    deleted_by text,
    deleted_reason text,
    retain_until timestamp with time zone,
    invoice_categories_seeded boolean DEFAULT false NOT NULL,
    legal_form text,
    ryczalt_rate numeric(4,2),
    accounting_records text,
    tax_form_legacy text,
    disabled_modules text[] DEFAULT array_append(array_append('{site_workers,cash_register}'::text[], 'tire_storage'::text), 'bookings'::text) NOT NULL,
    pkd_main text,
    ip_box boolean DEFAULT false NOT NULL,
    pkd_codes jsonb DEFAULT '[]'::jsonb NOT NULL,
    pkd_source text,
    pkd_updated_at timestamp with time zone,
    is_demo boolean DEFAULT false NOT NULL,
    demo_kind text,
    demo_last_used_at timestamp with time zone,
    brand_color text,
    demo_wishlist jsonb,
    category_template text,
    ai_categorize boolean DEFAULT false NOT NULL,
    invoice_inbox_token text,
    purchase_month_rule text,
    ksef_send_own_token_only boolean DEFAULT false NOT NULL,
    scope_sections_on text[] DEFAULT '{}'::text[] NOT NULL,
    owner_verified_at timestamp with time zone,
    owner_verified_method text,
    owner_verified_note text,
    CONSTRAINT companies_accounting_records_check CHECK (((accounting_records IS NULL) OR (accounting_records = ANY (ARRAY['kpir'::text, 'ewidencja_przychodow'::text, 'pelna_ksiegowosc'::text, 'brak'::text])))),
    CONSTRAINT companies_invoicing_mode_check CHECK ((invoicing_mode = ANY (ARRAY['external'::text, 'in_app'::text]))),
    CONSTRAINT companies_legal_form_check CHECK (((legal_form IS NULL) OR (legal_form = ANY (ARRAY['jdg'::text, 'spolka_cywilna'::text, 'spolka_jawna'::text, 'spolka_partnerska'::text, 'spolka_komandytowa'::text, 'spolka_komandytowo_akcyjna'::text, 'spolka_zoo'::text, 'spolka_akcyjna'::text, 'prosta_spolka_akcyjna'::text, 'inna'::text])))),
    CONSTRAINT companies_pkd_main_check CHECK (((pkd_main IS NULL) OR (pkd_main ~ '^[0-9]{2}\.[0-9]{2}$'::text))),
    CONSTRAINT companies_purchase_month_rule_check CHECK (((purchase_month_rule IS NULL) OR (purchase_month_rule = ANY (ARRAY['issue'::text, 'receipt'::text])))),
    CONSTRAINT companies_ryczalt_rate_check CHECK (((ryczalt_rate IS NULL) OR (ryczalt_rate = ANY (ARRAY[(2)::numeric, (3)::numeric, (5)::numeric, 5.5, 8.5, (10)::numeric, (12)::numeric, 12.5, (14)::numeric, (15)::numeric, (17)::numeric])))),
    CONSTRAINT companies_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'suspended'::text, 'pending'::text]))),
    CONSTRAINT companies_tax_form_check CHECK (((tax_form IS NULL) OR (tax_form = ANY (ARRAY['skala'::text, 'liniowy'::text, 'ryczalt'::text, 'karta_podatkowa'::text, 'cit_19'::text, 'cit_9'::text, 'estonski_cit'::text, 'not_set'::text, 'vat'::text, 'kpir'::text]))))
);


--
-- Name: company_access_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_access_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    action text NOT NULL,
    actor_id text,
    actor_name text,
    target_user_id text,
    target_name text,
    target_email text,
    role text,
    permissions jsonb,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_access_events_action_check CHECK ((action = ANY (ARRAY['invited'::text, 'invite_revoked'::text, 'granted'::text, 'changed'::text, 'removed'::text, 'share_confirmed'::text])))
);


--
-- Name: company_activity_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_activity_log (
    id bigint NOT NULL,
    company_id text NOT NULL,
    actor text NOT NULL,
    op_id text NOT NULL,
    table_name text NOT NULL,
    row_key text,
    parent_key text,
    action text NOT NULL,
    record_label text,
    page text,
    old_data jsonb,
    new_data jsonb,
    undoable boolean DEFAULT true NOT NULL,
    undo_block text,
    undone_at timestamp with time zone,
    undone_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_activity_log_action_check CHECK ((action = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text])))
);


--
-- Name: company_activity_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.company_activity_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: company_activity_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.company_activity_log_id_seq OWNED BY public.company_activity_log.id;


--
-- Name: company_admin_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_admin_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    company_name text,
    company_nip text,
    action text NOT NULL,
    actor_id text,
    actor_name text,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_admin_events_action_check CHECK ((action = ANY (ARRAY['deleted'::text, 'restored'::text, 'retention_set'::text, 'purged'::text, 'superadmin_access'::text, 'nip_attempt'::text])))
);


--
-- Name: company_bank_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_bank_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text,
    account_number text NOT NULL,
    bank_name text,
    swift text,
    currency text DEFAULT 'UAH'::text NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    online_banking_url text,
    kind text DEFAULT 'additional'::text NOT NULL,
    source text DEFAULT 'manual'::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    accountant_access boolean,
    CONSTRAINT company_bank_accounts_kind_chk CHECK ((kind = ANY (ARRAY['main'::text, 'additional'::text, 'vat'::text]))),
    CONSTRAINT company_bank_accounts_source_chk CHECK ((source = ANY (ARRAY['manual'::text, 'statement'::text, 'detected'::text]))),
    CONSTRAINT company_bank_accounts_status_chk CHECK ((status = ANY (ARRAY['active'::text, 'rejected'::text])))
);


--
-- Name: company_cash_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_cash_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    entry_date date DEFAULT CURRENT_DATE NOT NULL,
    amount numeric(15,2) DEFAULT 0 NOT NULL,
    description text,
    ref_type text,
    ref_id text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    deleted_by text,
    CONSTRAINT company_cash_entries_kind_check CHECK ((kind = ANY (ARRAY['opening'::text, 'in'::text, 'out'::text, 'include'::text, 'exclude'::text]))),
    CONSTRAINT company_cash_entries_ref_type_check CHECK (((ref_type IS NULL) OR (ref_type = ANY (ARRAY['bank_tx'::text, 'purchase'::text, 'sale_payment'::text, 'sale_invoice'::text, 'ksef_sale'::text, 'document'::text]))))
);


--
-- Name: company_contracts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_contracts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    category text DEFAULT 'other'::text NOT NULL,
    utility text,
    title text NOT NULL,
    counterparty_name text,
    counterparty_nip text,
    contract_number text,
    contract_date date,
    valid_from date,
    valid_to date,
    amount numeric(14,2),
    amount_period text,
    project_id uuid,
    notes text,
    file_name text,
    storage_path text,
    mime_type text,
    size_bytes bigint,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_contracts_amount_period_check CHECK (((amount_period IS NULL) OR (amount_period = ANY (ARRAY['once'::text, 'month'::text, 'quarter'::text, 'year'::text])))),
    CONSTRAINT company_contracts_category_check CHECK ((category = ANY (ARRAY['lease'::text, 'client'::text, 'supplier'::text, 'own'::text, 'other'::text]))),
    CONSTRAINT company_contracts_title_check CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 200))),
    CONSTRAINT company_contracts_utility_check CHECK (((utility IS NULL) OR (utility = ANY (ARRAY['power'::text, 'water'::text, 'gas'::text, 'heating'::text, 'waste'::text, 'phone'::text, 'internet'::text, 'insurance'::text, 'other'::text]))))
);


--
-- Name: company_custom_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_custom_roles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    description text,
    base_role text NOT NULL,
    access text[] DEFAULT '{}'::text[] NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_custom_roles_base_role_check CHECK ((base_role = ANY (ARRAY['company_admin'::text, 'hr'::text, 'invoicer'::text, 'viewer'::text, 'employee'::text]))),
    CONSTRAINT company_custom_roles_description_check CHECK (((description IS NULL) OR (char_length(description) <= 300))),
    CONSTRAINT company_custom_roles_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 60)))
);


--
-- Name: company_doc_folders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_doc_folders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_doc_folders_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 80)))
);


--
-- Name: company_file_transfer; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_file_transfer (
    company_id text NOT NULL,
    month date NOT NULL,
    original_bytes bigint DEFAULT 0 NOT NULL,
    original_count integer DEFAULT 0 NOT NULL,
    preview_bytes bigint DEFAULT 0 NOT NULL,
    preview_count integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: company_financing; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_financing (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text DEFAULT 'loan'::text NOT NULL,
    lender_type text DEFAULT 'company'::text NOT NULL,
    lender_name text NOT NULL,
    lender_nip text,
    match_hint text,
    agreed_amount numeric,
    interest_rate numeric,
    start_date date,
    repay_date date,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT company_financing_kind_check CHECK ((kind = ANY (ARRAY['loan'::text, 'lending'::text, 'own_contribution'::text, 'capital_contribution'::text, 'other'::text]))),
    CONSTRAINT company_financing_lender_type_check CHECK ((lender_type = ANY (ARRAY['company'::text, 'shareholder'::text, 'owner'::text, 'person'::text, 'other'::text])))
);


--
-- Name: company_financing_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_financing_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    financing_id uuid NOT NULL,
    company_id text NOT NULL,
    storage_path text NOT NULL,
    file_name text NOT NULL,
    mime_type text,
    size_bytes bigint,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: company_grants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_grants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    program text,
    status text DEFAULT 'opportunity'::text NOT NULL,
    amount_requested numeric(15,2),
    amount_granted numeric(15,2),
    amount_received numeric(15,2),
    amount_spent numeric(15,2),
    own_share_pct numeric(5,2),
    apply_deadline date,
    settle_deadline date,
    project_id uuid,
    responsible text,
    link text,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_grants_status_check CHECK ((status = ANY (ARRAY['opportunity'::text, 'applied'::text, 'granted'::text, 'settling'::text, 'settled'::text, 'rejected'::text])))
);


--
-- Name: company_invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_invitations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    email text,
    user_id text,
    role text DEFAULT 'viewer'::text NOT NULL,
    permissions text[] DEFAULT '{}'::text[] NOT NULL,
    message text,
    token text,
    status text DEFAULT 'pending'::text NOT NULL,
    created_by text,
    decided_by text,
    decided_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    requester_name text,
    requester_phone text,
    requester_position text,
    shared_by text,
    custom_role_id uuid,
    CONSTRAINT company_invitations_kind_check CHECK ((kind = ANY (ARRAY['invite'::text, 'request'::text]))),
    CONSTRAINT company_invitations_role_check CHECK ((role = ANY (ARRAY['company_owner'::text, 'company_admin'::text, 'accountant'::text, 'hr'::text, 'invoicer'::text, 'viewer'::text, 'employee'::text]))),
    CONSTRAINT company_invitations_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'rejected'::text, 'revoked'::text])))
);


--
-- Name: company_licenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_licenses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    license_type text DEFAULT 'other'::text NOT NULL,
    number text,
    issuer text,
    valid_from date,
    valid_until date,
    notes text,
    document_id uuid,
    document_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    reminder_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_licenses_check CHECK (((valid_until IS NULL) OR (valid_from IS NULL) OR (valid_until >= valid_from))),
    CONSTRAINT company_licenses_issuer_check CHECK (((issuer IS NULL) OR (char_length(issuer) <= 200))),
    CONSTRAINT company_licenses_license_type_check CHECK ((license_type = ANY (ARRAY['transport'::text, 'software'::text, 'concession'::text, 'permit'::text, 'certificate'::text, 'other'::text]))),
    CONSTRAINT company_licenses_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200))),
    CONSTRAINT company_licenses_notes_check CHECK (((notes IS NULL) OR (char_length(notes) <= 1000))),
    CONSTRAINT company_licenses_number_check CHECK (((number IS NULL) OR (char_length(number) <= 100)))
);


--
-- Name: company_onboarding; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_onboarding (
    company_id text NOT NULL,
    required boolean DEFAULT false NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    company_confirmed_at timestamp with time zone,
    description text,
    conversation jsonb DEFAULT '[]'::jsonb NOT NULL,
    analysis jsonb,
    suggested_modules jsonb,
    chosen_modules jsonb,
    shortcuts jsonb,
    suggestion_dismissed_at timestamp with time zone,
    completed_at timestamp with time zone,
    completed_by text,
    modules_changed_at timestamp with time zone,
    modules_changed_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    interview jsonb,
    module_wishes jsonb,
    activity_code text,
    CONSTRAINT company_onboarding_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'in_progress'::text, 'completed'::text])))
);


--
-- Name: company_phones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_phones (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    phone_number text NOT NULL,
    contact_name text,
    is_primary boolean DEFAULT false,
    receives_whatsapp boolean DEFAULT true,
    can_send_documents boolean DEFAULT true,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: company_stamp_uses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_stamp_uses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id text,
    stamp_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    source_kind text NOT NULL,
    source_id text,
    source_name text,
    result_kind text NOT NULL,
    result_id text,
    file_name text,
    file_sha256 text,
    placements jsonb,
    ip text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: company_stamps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_stamps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text DEFAULT 'stamp'::text NOT NULL,
    label text NOT NULL,
    person_name text,
    person_function text,
    storage_path text NOT NULL,
    width_px integer,
    height_px integer,
    width_mm numeric(5,1) DEFAULT 40 NOT NULL,
    allowed_user_ids text[] DEFAULT '{}'::text[] NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone,
    deleted_at timestamp with time zone,
    deleted_by text,
    CONSTRAINT company_stamps_kind_check CHECK ((kind = ANY (ARRAY['stamp'::text, 'signature'::text, 'stamp_signature'::text])))
);


--
-- Name: company_users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_users (
    id text NOT NULL,
    user_id text NOT NULL,
    company_id text NOT NULL,
    role text NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    roles text[] DEFAULT ARRAY['viewer'::text],
    receives_whatsapp_notifications boolean DEFAULT false,
    receives_panel_notifications boolean DEFAULT true,
    is_primary_contact boolean DEFAULT false,
    whatsapp_number text,
    notification_email text,
    can_send_missing_notifications boolean DEFAULT false,
    can_receive_missing_notifications boolean DEFAULT false,
    permissions text[],
    shared_by text,
    share_status text,
    share_decided_at timestamp with time zone,
    custom_role_id uuid,
    CONSTRAINT company_users_role_check CHECK ((role = ANY (ARRAY['company_owner'::text, 'company_admin'::text, 'accountant'::text, 'hr'::text, 'invoicer'::text, 'viewer'::text, 'employee'::text]))),
    CONSTRAINT company_users_share_status_check CHECK (((share_status IS NULL) OR (share_status = ANY (ARRAY['pending'::text, 'confirmed'::text]))))
);


--
-- Name: contractor_payment_terms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contractor_payment_terms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    contractor_key text NOT NULL,
    contractor_name text,
    rule jsonb NOT NULL,
    note text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT contractor_payment_terms_kind_check CHECK (((rule ->> 'kind'::text) = ANY (ARRAY['days'::text, 'cutoff'::text])))
);


--
-- Name: conversations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.conversations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text,
    contact_phone text NOT NULL,
    contact_name text,
    last_message_at timestamp with time zone DEFAULT now(),
    last_message_preview text,
    unread_count integer DEFAULT 0,
    status text DEFAULT 'active'::text,
    assigned_to_user_id text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT conversations_status_check CHECK ((status = ANY (ARRAY['active'::text, 'archived'::text, 'resolved'::text])))
);


--
-- Name: costing_kit_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.costing_kit_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kit_id uuid NOT NULL,
    material_id uuid NOT NULL,
    consumption numeric(12,4) DEFAULT 0 NOT NULL,
    reserve_pct numeric(7,2) DEFAULT 10 NOT NULL,
    role text DEFAULT 'aux'::text NOT NULL,
    source text DEFAULT 'user'::text NOT NULL,
    proposal boolean DEFAULT false NOT NULL,
    note text,
    sort integer DEFAULT 0 NOT NULL
);


--
-- Name: costing_kits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.costing_kits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    unit text DEFAULT 'm²'::text NOT NULL,
    category text,
    note text,
    source_url text,
    sort integer DEFAULT 0 NOT NULL,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: costing_material_purchases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.costing_material_purchases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    ksef_invoice_id uuid NOT NULL,
    line_no integer NOT NULL,
    invoice_number text,
    seller_name text,
    issue_date date,
    line_name text NOT NULL,
    purchase_key text NOT NULL,
    unit text,
    quantity numeric(14,4),
    unit_net numeric(14,4) NOT NULL,
    package_qty numeric(12,4) DEFAULT 1 NOT NULL,
    package_unit text DEFAULT 'szt.'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: costing_materials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.costing_materials (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    brand text,
    package_qty numeric(12,4) DEFAULT 1 NOT NULL,
    unit text DEFAULT 'kg'::text NOT NULL,
    price_net numeric(12,2) DEFAULT 0 NOT NULL,
    category text,
    source text DEFAULT 'user'::text NOT NULL,
    proposal boolean DEFAULT false NOT NULL,
    note text,
    sort integer DEFAULT 0 NOT NULL,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    purchase_key text,
    pending_price numeric(12,2),
    pending_ref text,
    pending_note text,
    pending_at timestamp with time zone,
    pending_invoice_id uuid,
    last_purchase_ref text
);


--
-- Name: costing_purchase_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.costing_purchase_links (
    company_id text NOT NULL,
    purchase_key text NOT NULL,
    material_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: costing_purchase_scans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.costing_purchase_scans (
    ksef_invoice_id uuid NOT NULL,
    company_id text NOT NULL,
    material_lines integer DEFAULT 0 NOT NULL,
    scanned_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: customer_comm_channels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customer_comm_channels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    channel text NOT NULL,
    mode text DEFAULT 'manual'::text NOT NULL,
    provider text DEFAULT 'manual'::text NOT NULL,
    status text DEFAULT 'off'::text NOT NULL,
    sender_number text,
    sender_name text,
    provider_ref text,
    waba_id text,
    account_ref text,
    secret_sealed text,
    request_note text,
    requested_by text,
    requested_at timestamp with time zone,
    activated_at timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    number_cost numeric(12,4),
    number_cost_currency text,
    number_price numeric(12,2),
    CONSTRAINT customer_comm_channels_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'sms'::text, 'email'::text]))),
    CONSTRAINT customer_comm_channels_mode_check CHECK ((mode = ANY (ARRAY['own'::text, 'misk'::text, 'manual'::text]))),
    CONSTRAINT customer_comm_channels_provider_check CHECK ((provider = ANY (ARRAY['meta'::text, 'twilio'::text, 'smsapi'::text, 'resend'::text, 'manual'::text]))),
    CONSTRAINT customer_comm_channels_status_check CHECK ((status = ANY (ARRAY['active'::text, 'pending'::text, 'off'::text])))
);


--
-- Name: customer_comm_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customer_comm_settings (
    company_id text NOT NULL,
    allowed_roles text[] DEFAULT ARRAY['company_owner'::text, 'company_admin'::text, 'invoicer'::text] NOT NULL,
    reply_to_email text,
    email_sender_name text,
    price_sms numeric(10,4),
    price_wa numeric(10,4),
    price_wa_template numeric(10,4),
    monthly_limit integer DEFAULT 0 NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: customer_contacts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customer_contacts (
    company_id text NOT NULL,
    contractor_key text NOT NULL,
    name text,
    phone text,
    email text,
    preferred_channel text,
    consent_service boolean,
    consent_service_at timestamp with time zone,
    consent_service_source text,
    consent_marketing boolean,
    consent_marketing_at timestamp with time zone,
    consent_marketing_source text,
    notes text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT customer_contacts_preferred_channel_check CHECK ((preferred_channel = ANY (ARRAY['whatsapp'::text, 'sms'::text, 'email'::text])))
);


--
-- Name: customer_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customer_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    contractor_key text,
    direction text NOT NULL,
    channel text NOT NULL,
    mode text DEFAULT 'api'::text NOT NULL,
    provider text,
    status text NOT NULL,
    from_address text,
    to_address text,
    subject text,
    body text DEFAULT ''::text NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    ref_type text,
    ref_id text,
    ref_label text,
    event text,
    purpose text,
    template_key text,
    dedupe_key text,
    provider_message_id text,
    sender_channel_id uuid,
    sent_by text,
    sent_by_name text,
    approved_by text,
    approved_by_name text,
    error text,
    cost numeric(10,4) DEFAULT 0 NOT NULL,
    currency text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    delivered_at timestamp with time zone,
    read_at timestamp with time zone,
    confirmed_at timestamp with time zone,
    bill_status text,
    bill_plan text,
    bill_category text,
    bill_country text,
    bill_units integer,
    bill_hold numeric(12,4),
    bill_price numeric(12,4),
    bill_package_id uuid,
    provider_cost numeric(12,5),
    provider_cost_currency text,
    provider_cost_source text,
    provider_billable boolean,
    CONSTRAINT customer_messages_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'sms'::text, 'email'::text]))),
    CONSTRAINT customer_messages_direction_check CHECK ((direction = ANY (ARRAY['out'::text, 'in'::text]))),
    CONSTRAINT customer_messages_mode_check CHECK ((mode = ANY (ARRAY['api'::text, 'manual'::text])))
);


--
-- Name: customer_msg_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customer_msg_templates (
    company_id text NOT NULL,
    event text NOT NULL,
    body text NOT NULL,
    channel text,
    auto boolean DEFAULT false NOT NULL,
    active boolean DEFAULT true NOT NULL,
    wa_template text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT customer_msg_templates_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'sms'::text, 'email'::text])))
);


--
-- Name: customer_shared_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customer_shared_files (
    token text NOT NULL,
    company_id text NOT NULL,
    message_id uuid,
    bucket text NOT NULL,
    path text NOT NULL,
    file_name text NOT NULL,
    mime_type text,
    size_bytes integer,
    expires_at timestamp with time zone NOT NULL,
    open_count integer DEFAULT 0 NOT NULL,
    last_opened_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: demo_leads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.demo_leads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text,
    name text NOT NULL,
    email text NOT NULL,
    phone text,
    company_name text,
    demo_kind text NOT NULL,
    consent_contact boolean DEFAULT false NOT NULL,
    ip_hash text,
    user_agent text,
    status text DEFAULT 'new'::text NOT NULL,
    note text,
    visits integer DEFAULT 1 NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    personalization jsonb,
    source_user_id text,
    source_role text,
    views jsonb DEFAULT '[]'::jsonb NOT NULL
);


--
-- Name: document_handovers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_handovers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    direction text NOT NULL,
    number text NOT NULL,
    handover_date date NOT NULL,
    period_from text,
    period_to text,
    office_name text,
    office_person text,
    client_person text,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    notes text,
    status text DEFAULT 'draft'::text NOT NULL,
    confirmed_at timestamp with time zone,
    confirmed_by text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT document_handovers_direction_check CHECK ((direction = ANY (ARRAY['to_office'::text, 'to_client'::text]))),
    CONSTRAINT document_handovers_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'confirmed'::text])))
);


--
-- Name: document_status_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_status_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    document_id uuid,
    ksef_invoice_id uuid,
    status text NOT NULL,
    previous_status text,
    note text,
    changed_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT document_status_history_check CHECK (((document_id IS NOT NULL) OR (ksef_invoice_id IS NOT NULL))),
    CONSTRAINT document_status_history_status_check CHECK ((status = ANY (ARRAY['received'::text, 'to_verify'::text, 'to_clarify'::text, 'approved'::text, 'booked'::text, 'rejected'::text])))
);


--
-- Name: documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    document_type text DEFAULT 'other'::text NOT NULL,
    status text DEFAULT 'received'::text NOT NULL,
    file_name text NOT NULL,
    original_file_name text,
    description text,
    file_path text,
    file_url text,
    mime_type text,
    file_size bigint,
    source text DEFAULT 'upload'::text,
    category text,
    month text,
    related_invoice_id text,
    ai_invoice_number text,
    ai_issue_date date,
    ai_sale_date date,
    ai_contractor_nip text,
    ai_contractor_name text,
    ai_net_amount numeric(14,2),
    ai_vat_amount numeric(14,2),
    ai_gross_amount numeric(14,2),
    ai_currency text,
    ai_category text,
    ai_confidence numeric(5,2),
    uploaded_by text,
    approved_by text,
    approved_at timestamp with time zone,
    is_test_data boolean DEFAULT false NOT NULL,
    test_batch_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    project_id uuid,
    amount numeric(15,2),
    currency text,
    doc_date date,
    counterparty text,
    bank_transaction_id uuid,
    insurance_policy_id uuid,
    verification_status text,
    verification_note text,
    tax_authority text,
    vehicle_id uuid,
    payment_method text,
    paid_at date,
    refund_status text,
    sales_invoice_id uuid,
    ksef_invoice_id uuid,
    duplicate_of uuid,
    superseded_at timestamp with time zone,
    lease_id uuid,
    lease_doc_type text,
    purchase_ai_at timestamp with time zone,
    purchase_ai_error text,
    photo_draft_at timestamp with time zone,
    photo_draft_error text,
    photo_reviewed_at timestamp with time zone,
    photo_reviewed_by text,
    photo_doubts jsonb,
    bundle_id uuid,
    bundle_status text,
    bundle_pages text,
    bundle_error text,
    bundle_claimed_at timestamp with time zone,
    status_note text,
    status_changed_at timestamp with time zone,
    status_changed_by text,
    file_sha256 text,
    e_signature text,
    e_signed_at timestamp with time zone,
    e_signed_by text,
    e_signed_count integer,
    e_signed_file_path text,
    e_signed_file_url text,
    e_signed_file_name text,
    e_signed_mime text,
    unsigned_file_path text,
    unsigned_file_url text,
    folder_key text,
    company_contract_id uuid,
    CONSTRAINT documents_lease_doc_type_check CHECK (((lease_doc_type IS NULL) OR (lease_doc_type = ANY (ARRAY['contract'::text, 'schedule'::text, 'annex'::text, 'other'::text])))),
    CONSTRAINT documents_tax_authority_check CHECK ((tax_authority = ANY (ARRAY['zus'::text, 'us'::text]))),
    CONSTRAINT documents_verification_status_check CHECK ((verification_status = ANY (ARRAY['ok'::text, 'to_verify'::text])))
);


--
-- Name: email_inbound_blocked; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_inbound_blocked (
    company_id text NOT NULL,
    sender text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by text
);


--
-- Name: email_inbound_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_inbound_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider_id text NOT NULL,
    company_id text NOT NULL,
    from_email text,
    subject text,
    attachments integer DEFAULT 0 NOT NULL,
    saved integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'processing'::text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    message_id text,
    replied_at timestamp with time zone,
    replied_by text,
    reply_text text,
    body_text text,
    attachment_list jsonb,
    handled_at timestamp with time zone,
    handled_by text,
    handled_action text,
    opened_at timestamp with time zone
);


--
-- Name: email_signatures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_signatures (
    company_id text NOT NULL,
    user_id text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    full_name text,
    phone text,
    company_lines text,
    logo_data text,
    show_logo boolean DEFAULT true NOT NULL,
    theme text DEFAULT 'dark'::text NOT NULL,
    logo_token uuid DEFAULT gen_random_uuid() NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT email_signatures_theme_check CHECK ((theme = ANY (ARRAY['dark'::text, 'light'::text])))
);


--
-- Name: employees; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employees (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    email text,
    phone text,
    pesel text,
    "position" text,
    department text,
    hire_date date,
    birth_date date,
    street_address text,
    city text,
    postal_code text,
    status text DEFAULT 'active'::text NOT NULL,
    contract_type text DEFAULT 'employment_contract'::text NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    zus_pension_right text,
    zus_disability text,
    fp_relief text,
    fp_relief_until date,
    id_doc_type text,
    id_doc_number text,
    waiting_exempt text,
    pit2 boolean DEFAULT true NOT NULL,
    ppk boolean DEFAULT false NOT NULL,
    elevated_costs boolean DEFAULT false NOT NULL,
    youth_relief boolean DEFAULT true NOT NULL,
    student boolean DEFAULT false NOT NULL,
    education text,
    nip text,
    bank_account text,
    CONSTRAINT employees_contract_type_check CHECK ((contract_type = ANY (ARRAY['employment_contract'::text, 'civil_law'::text, 'task_order'::text, 'b2b'::text, 'other'::text]))),
    CONSTRAINT employees_status_check CHECK ((status = ANY (ARRAY['active'::text, 'on_leave'::text, 'terminated'::text, 'suspended'::text])))
);


--
-- Name: employment_contracts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employment_contracts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    employee_id uuid NOT NULL,
    contract_number text,
    contract_type text DEFAULT 'employment_contract'::text NOT NULL,
    start_date date NOT NULL,
    end_date date,
    is_permanent boolean DEFAULT false NOT NULL,
    salary_gross numeric(12,2) DEFAULT 0 NOT NULL,
    salary_currency text DEFAULT 'UAH'::text NOT NULL,
    salary_type text DEFAULT 'monthly'::text NOT NULL,
    hours_per_week numeric(5,2) DEFAULT 40 NOT NULL,
    work_location text,
    document_url text,
    is_active boolean DEFAULT true NOT NULL,
    termination_date date,
    termination_reason text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employment_contracts_contract_type_check CHECK ((contract_type = ANY (ARRAY['employment_contract'::text, 'civil_law'::text, 'task_order'::text, 'b2b'::text, 'other'::text]))),
    CONSTRAINT employment_contracts_salary_type_check CHECK ((salary_type = ANY (ARRAY['monthly'::text, 'hourly'::text, 'project-based'::text])))
);


--
-- Name: equipment_inspections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.equipment_inspections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    subject_kind text DEFAULT 'other'::text NOT NULL,
    subject_id uuid,
    subject_name text NOT NULL,
    kind text DEFAULT 'other'::text NOT NULL,
    device_category text,
    registry_number text,
    inspector text,
    last_date date,
    due_date date,
    notes text,
    document_id uuid,
    reminder_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT equipment_inspections_check CHECK (((subject_kind = 'other'::text) OR (subject_id IS NOT NULL))),
    CONSTRAINT equipment_inspections_device_category_check CHECK (((device_category IS NULL) OR (device_category = ANY (ARRAY['forklift'::text, 'platform'::text, 'crane'::text, 'hoist'::text, 'pressure'::text, 'other'::text])))),
    CONSTRAINT equipment_inspections_inspector_check CHECK (((inspector IS NULL) OR (char_length(inspector) <= 200))),
    CONSTRAINT equipment_inspections_kind_check CHECK ((kind = ANY (ARRAY['technical'::text, 'udt_periodic'::text, 'udt_adhoc'::text, 'tachograph'::text, 'electrical'::text, 'service'::text, 'other'::text]))),
    CONSTRAINT equipment_inspections_notes_check CHECK (((notes IS NULL) OR (char_length(notes) <= 1000))),
    CONSTRAINT equipment_inspections_registry_number_check CHECK (((registry_number IS NULL) OR (char_length(registry_number) <= 60))),
    CONSTRAINT equipment_inspections_subject_kind_check CHECK ((subject_kind = ANY (ARRAY['vehicle'::text, 'tool'::text, 'lease'::text, 'other'::text]))),
    CONSTRAINT equipment_inspections_subject_name_check CHECK (((char_length(subject_name) >= 1) AND (char_length(subject_name) <= 200)))
);


--
-- Name: expense_refund_payees; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.expense_refund_payees (
    company_id text NOT NULL,
    person_key text NOT NULL,
    name text NOT NULL,
    bank_account text,
    email text,
    phone text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT expense_refund_payees_person_key_check CHECK ((person_key ~ '^[uewp]:[A-Za-z0-9_-]{1,64}$'::text))
);


--
-- Name: faq_patterns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.faq_patterns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    intent_key character varying(100) NOT NULL,
    display_name character varying(255) NOT NULL,
    sample_questions jsonb DEFAULT '[]'::jsonb,
    answer_template text,
    requires_accountant_approval boolean DEFAULT true,
    category character varying(100) DEFAULT 'general'::character varying,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: fixed_asset_changes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fixed_asset_changes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    asset_id uuid NOT NULL,
    change_date date NOT NULL,
    amount numeric(15,2) NOT NULL,
    document_number text,
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: fixed_asset_skips; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fixed_asset_skips (
    company_id text NOT NULL,
    ksef_invoice_id uuid NOT NULL,
    line_no text DEFAULT ''::text NOT NULL,
    skipped_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: fixed_assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fixed_assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text DEFAULT 'st'::text NOT NULL,
    name text NOT NULL,
    inventory_number text,
    kst text,
    acquisition_date date,
    commissioning_date date NOT NULL,
    document_number text,
    ksef_invoice_id uuid,
    initial_value numeric(15,2) NOT NULL,
    method text DEFAULT 'linear'::text NOT NULL,
    rate numeric(6,2) DEFAULT 20 NOT NULL,
    degressive_factor numeric(3,1),
    opening_depreciation numeric(15,2) DEFAULT 0 NOT NULL,
    opening_month text,
    cost_limit numeric(15,2),
    liquidation_date date,
    liquidation_reason text,
    location text,
    person_responsible text,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    ksef_line_no text,
    CONSTRAINT fixed_assets_initial_value_check CHECK ((initial_value >= (0)::numeric)),
    CONSTRAINT fixed_assets_kind_check CHECK ((kind = ANY (ARRAY['st'::text, 'wnip'::text, 'wyp'::text]))),
    CONSTRAINT fixed_assets_method_check CHECK ((method = ANY (ARRAY['linear'::text, 'degressive'::text, 'one_time'::text, 'none'::text]))),
    CONSTRAINT fixed_assets_name_check CHECK ((length(btrim(name)) > 0)),
    CONSTRAINT fixed_assets_opening_month_check CHECK (((opening_month IS NULL) OR (opening_month ~ '^\d{4}-\d{2}$'::text))),
    CONSTRAINT fixed_assets_rate_check CHECK (((rate >= (0)::numeric) AND (rate <= (100)::numeric)))
);


--
-- Name: gl_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gl_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    number text NOT NULL,
    name text NOT NULL,
    type text DEFAULT 'aktywno-pasywne'::text NOT NULL,
    bs_position text,
    bs_position_credit text,
    pl_position text,
    settlement boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tax_flag text,
    jpk_marker text,
    jpk_marker2 text,
    jpk_pd text,
    CONSTRAINT gl_accounts_number_check CHECK ((number ~ '^[0-9][0-9A-Za-z.-]*$'::text)),
    CONSTRAINT gl_accounts_tax_flag_check CHECK (((tax_flag IS NULL) OR (tax_flag = ANY (ARRAY['nkup'::text, 'npnp'::text])))),
    CONSTRAINT gl_accounts_type_check CHECK ((type = ANY (ARRAY['aktywne'::text, 'pasywne'::text, 'aktywno-pasywne'::text, 'wynikowe'::text, 'pozabilansowe'::text])))
);


--
-- Name: gl_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gl_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    year integer NOT NULL,
    journal text DEFAULT 'PK'::text NOT NULL,
    entry_no integer,
    doc_number text NOT NULL,
    doc_date date NOT NULL,
    operation_date date,
    booking_date date NOT NULL,
    description text NOT NULL,
    counterparty_nip text,
    counterparty_name text,
    status text DEFAULT 'buffer'::text NOT NULL,
    source_key text,
    created_by text,
    posted_by text,
    posted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gl_entries_journal_check CHECK ((journal = ANY (ARRAY['BO'::text, 'SPR'::text, 'ZAK'::text, 'BANK'::text, 'KAS'::text, 'PLA'::text, 'AM'::text, 'PK'::text, 'ZAM'::text]))),
    CONSTRAINT gl_entries_status_check CHECK ((status = ANY (ARRAY['buffer'::text, 'posted'::text])))
);


--
-- Name: gl_fiscal_years; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gl_fiscal_years (
    company_id text NOT NULL,
    year integer NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    closed_at timestamp with time zone,
    closed_by text,
    CONSTRAINT gl_fiscal_years_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text])))
);


--
-- Name: gl_jpk_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gl_jpk_settings (
    company_id text NOT NULL,
    tax_office_code text,
    voivodeship text,
    county text,
    commune text,
    street text,
    house_no text,
    flat_no text,
    city text,
    postal_code text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gl_jpk_settings_tax_office_code_check CHECK (((tax_office_code IS NULL) OR (tax_office_code ~ '^\d{4}$'::text)))
);


--
-- Name: gl_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gl_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    entry_id uuid NOT NULL,
    account_number text NOT NULL,
    side text NOT NULL,
    amount numeric(15,2) NOT NULL,
    description text,
    counterparty_nip text,
    counterparty_name text,
    settlement_doc text,
    due_date date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gl_lines_amount_check CHECK ((amount <> (0)::numeric)),
    CONSTRAINT gl_lines_side_check CHECK ((side = ANY (ARRAY['Wn'::text, 'Ma'::text])))
);


--
-- Name: hr_alerts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_alerts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    alert_type text DEFAULT 'other'::text NOT NULL,
    title text NOT NULL,
    description text,
    employee_id uuid,
    contract_id uuid,
    alert_date date DEFAULT CURRENT_DATE NOT NULL,
    due_date date,
    status text DEFAULT 'active'::text NOT NULL,
    priority text DEFAULT 'normal'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hr_alerts_alert_type_check CHECK ((alert_type = ANY (ARRAY['contract_ending'::text, 'license_expiring'::text, 'medical_exam_due'::text, 'training_due'::text, 'other'::text]))),
    CONSTRAINT hr_alerts_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'critical'::text]))),
    CONSTRAINT hr_alerts_status_check CHECK ((status = ANY (ARRAY['active'::text, 'completed'::text, 'dismissed'::text])))
);


--
-- Name: hr_contract_register; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_contract_register (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    worker_id uuid NOT NULL,
    parent_id uuid,
    doc_type text DEFAULT 'contract'::text NOT NULL,
    kind text NOT NULL,
    number text,
    status text DEFAULT 'draft'::text NOT NULL,
    start_date date,
    end_date date,
    params jsonb DEFAULT '{}'::jsonb NOT NULL,
    missing text[] DEFAULT '{}'::text[] NOT NULL,
    template_id text,
    template_name text,
    legal_review boolean DEFAULT true NOT NULL,
    body text,
    filled_text text,
    pdf_document_id uuid,
    scan_document_id uuid,
    source text DEFAULT 'web'::text NOT NULL,
    created_by text,
    approved_by text,
    approved_at timestamp with time zone,
    signed_at timestamp with time zone,
    signed_by text,
    terminated_at date,
    terminated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hr_contract_register_doc_type_check CHECK ((doc_type = ANY (ARRAY['contract'::text, 'annex'::text]))),
    CONSTRAINT hr_contract_register_kind_check CHECK ((kind = ANY (ARRAY['civil_law'::text, 'employment_contract'::text]))),
    CONSTRAINT hr_contract_register_source_check CHECK ((source = ANY (ARRAY['web'::text, 'whatsapp'::text, 'miska'::text]))),
    CONSTRAINT hr_contract_register_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'to_sign'::text, 'signed'::text, 'terminated'::text])))
);


--
-- Name: hr_contract_sign_reminders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_contract_sign_reminders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    worker_id uuid NOT NULL,
    kind text NOT NULL,
    sign_status text,
    sent_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_on date DEFAULT CURRENT_DATE NOT NULL,
    sent_by text,
    channels jsonb DEFAULT '{}'::jsonb NOT NULL,
    recipients text[] DEFAULT '{}'::text[] NOT NULL,
    message text,
    CONSTRAINT hr_contract_sign_reminders_kind_check CHECK ((kind = ANY (ARRAY['auto'::text, 'manual'::text, 'cancelled'::text, 'done'::text])))
);


--
-- Name: hr_contract_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_contract_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    body text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    approved_at timestamp with time zone,
    approved_by text,
    CONSTRAINT hr_contract_templates_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 30000))),
    CONSTRAINT hr_contract_templates_kind_check CHECK ((kind = ANY (ARRAY['civil_law'::text, 'employment_contract'::text]))),
    CONSTRAINT hr_contract_templates_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 120)))
);


--
-- Name: hr_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    employee_id uuid,
    document_type text DEFAULT 'other'::text NOT NULL,
    document_name text NOT NULL,
    document_url text,
    upload_date timestamp with time zone DEFAULT now() NOT NULL,
    expiry_date date,
    status text DEFAULT 'active'::text NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hr_documents_status_check CHECK ((status = ANY (ARRAY['active'::text, 'archived'::text, 'expired'::text])))
);


--
-- Name: hr_payroll_recon_imports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_payroll_recon_imports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    people jsonb DEFAULT '[]'::jsonb NOT NULL,
    row_count integer DEFAULT 0 NOT NULL,
    date_from date,
    date_to date,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hr_payroll_recon_imports_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200)))
);


--
-- Name: hr_payroll_recon_marks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_payroll_recon_marks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    source text NOT NULL,
    person_key text NOT NULL,
    status text NOT NULL,
    amount numeric(14,2),
    note text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hr_payroll_recon_marks_note_check CHECK (((note IS NULL) OR (char_length(note) <= 1000))),
    CONSTRAINT hr_payroll_recon_marks_person_key_check CHECK (((char_length(person_key) >= 1) AND (char_length(person_key) <= 200))),
    CONSTRAINT hr_payroll_recon_marks_source_check CHECK (((char_length(source) >= 1) AND (char_length(source) <= 80))),
    CONSTRAINT hr_payroll_recon_marks_status_check CHECK ((status = ANY (ARRAY['demand_sent'::text, 'deduct_next'::text, 'settled'::text])))
);


--
-- Name: hr_postings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_postings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    worker_id uuid,
    person_name text NOT NULL,
    host_country text NOT NULL,
    kind text DEFAULT 'posting'::text NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    sector text,
    job_title text,
    work_description text,
    client_name text,
    client_address text,
    client_tax_id text,
    work_address text,
    contact_name text,
    contact_address text,
    contact_phone text,
    docs_place text,
    a1_status text DEFAULT 'todo'::text NOT NULL,
    a1_applied_at date,
    a1_number text,
    a1_valid_from date,
    a1_valid_until date,
    declaration_status text DEFAULT 'todo'::text NOT NULL,
    declaration_ref text,
    declaration_submitted_at date,
    notes text,
    a1_reminder_month_sent_at timestamp with time zone,
    a1_reminder_2w_sent_at timestamp with time zone,
    a1_reminder_week_sent_at timestamp with time zone,
    start_reminder_sent_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    files jsonb DEFAULT '[]'::jsonb NOT NULL,
    ai_proposal jsonb,
    source text,
    CONSTRAINT hr_postings_a1_status_check CHECK ((a1_status = ANY (ARRAY['todo'::text, 'applied'::text, 'issued'::text, 'refused'::text, 'not_needed'::text]))),
    CONSTRAINT hr_postings_check CHECK ((end_date >= start_date)),
    CONSTRAINT hr_postings_declaration_status_check CHECK ((declaration_status = ANY (ARRAY['todo'::text, 'submitted'::text, 'not_needed'::text]))),
    CONSTRAINT hr_postings_host_country_check CHECK ((host_country ~ '^[A-Z]{2}$'::text)),
    CONSTRAINT hr_postings_kind_check CHECK ((kind = ANY (ARRAY['posting'::text, 'multi_state'::text]))),
    CONSTRAINT hr_postings_notes_check CHECK (((notes IS NULL) OR (char_length(notes) <= 4000))),
    CONSTRAINT hr_postings_person_name_check CHECK (((char_length(person_name) >= 1) AND (char_length(person_name) <= 200)))
);


--
-- Name: hr_required_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_required_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    "position" text DEFAULT '*'::text NOT NULL,
    kind text NOT NULL,
    title text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: hr_timesheet_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_timesheet_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    timesheet_id uuid NOT NULL,
    company_id text NOT NULL,
    action text NOT NULL,
    user_id text,
    user_name text,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hr_timesheet_events_action_check CHECK ((action = ANY (ARRAY['saved'::text, 'submitted'::text, 'withdrawn'::text, 'accepted'::text, 'returned'::text])))
);


--
-- Name: hr_timesheets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_timesheets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    group_id uuid NOT NULL,
    period text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    rows jsonb DEFAULT '[]'::jsonb NOT NULL,
    note text,
    submitted_by text,
    submitted_name text,
    submitted_at timestamp with time zone,
    accepted_by text,
    accepted_name text,
    accepted_at timestamp with time zone,
    return_note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hr_timesheets_note_check CHECK (((note IS NULL) OR (char_length(note) <= 1000))),
    CONSTRAINT hr_timesheets_period_check CHECK ((period ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT hr_timesheets_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'accepted'::text, 'returned'::text])))
);


--
-- Name: hr_work_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hr_work_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    leader_user_ids text[] DEFAULT '{}'::text[] NOT NULL,
    worker_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hr_work_groups_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 120)))
);


--
-- Name: insurance_history_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.insurance_history_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    employee_id uuid NOT NULL,
    token text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    completed_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: insurance_periods; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.insurance_periods (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    employee_id uuid NOT NULL,
    date_from date NOT NULL,
    date_to date,
    payer text,
    source text DEFAULT 'manual'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    kind text,
    document text
);


--
-- Name: insurance_policies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.insurance_policies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    policy_number text NOT NULL,
    policy_type text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    insurer_name text NOT NULL,
    insured_object text,
    start_date date NOT NULL,
    end_date date NOT NULL,
    premium_amount numeric(10,2) DEFAULT 0 NOT NULL,
    premium_frequency text DEFAULT 'annual'::text NOT NULL,
    next_payment_date date,
    next_payment_amount numeric(10,2),
    agent_name text,
    agent_phone text,
    agent_email text,
    document_url text,
    notes text,
    source text DEFAULT 'manual'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    reminders_enabled boolean DEFAULT true NOT NULL,
    reminder_month_sent_at timestamp with time zone,
    reminder_week_sent_at timestamp with time zone,
    document_name text,
    payment_confirmation_url text,
    payment_confirmation_name text,
    payment_confirmed_at timestamp with time zone,
    payment_due_date date,
    payment_reminder_sent_on date,
    vehicle_id uuid,
    CONSTRAINT insurance_policies_policy_type_check CHECK ((policy_type = ANY (ARRAY['oc_auto'::text, 'ac_auto'::text, 'oc_firm'::text, 'life'::text, 'property'::text, 'health'::text, 'other'::text]))),
    CONSTRAINT insurance_policies_premium_frequency_check CHECK ((premium_frequency = ANY (ARRAY['monthly'::text, 'quarterly'::text, 'annual'::text, 'one_time'::text]))),
    CONSTRAINT insurance_policies_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'whatsapp'::text, 'upload'::text, 'ai'::text]))),
    CONSTRAINT insurance_policies_status_check CHECK ((status = ANY (ARRAY['active'::text, 'expiring_soon'::text, 'expired'::text, 'cancelled'::text])))
);


--
-- Name: integration_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.integration_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id uuid NOT NULL,
    system_name text NOT NULL,
    description text NOT NULL,
    priority text DEFAULT 'medium'::text NOT NULL,
    contact_email text NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT integration_requests_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text]))),
    CONSTRAINT integration_requests_status_check CHECK ((status = ANY (ARRAY['new'::text, 'in_analysis'::text, 'planned'::text, 'rejected'::text, 'completed'::text])))
);


--
-- Name: intent_patterns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.intent_patterns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    intent_type text NOT NULL,
    pattern text NOT NULL,
    pattern_type text DEFAULT 'contains'::text,
    priority integer DEFAULT 10,
    is_active boolean DEFAULT true,
    description text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    created_by text,
    CONSTRAINT intent_patterns_intent_type_check CHECK ((intent_type = ANY (ARRAY['ask_zus_due'::text, 'ask_vat_due'::text, 'ask_pit_due'::text, 'ask_cit_due'::text, 'ask_ppe_due'::text, 'ask_pfron_due'::text, 'ask_all_taxes_due'::text, 'greeting'::text, 'help'::text, 'upload_document'::text]))),
    CONSTRAINT intent_patterns_pattern_type_check CHECK ((pattern_type = ANY (ARRAY['exact'::text, 'contains'::text, 'starts_with'::text, 'ends_with'::text, 'regex'::text])))
);


--
-- Name: intent_responses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.intent_responses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    intent_type text NOT NULL,
    response_template text NOT NULL,
    is_default boolean DEFAULT false,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: intent_usage_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.intent_usage_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    intent_type text NOT NULL,
    pattern_matched text,
    phone_number text,
    message_preview text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: intent_usage_monthly; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.intent_usage_monthly AS
 SELECT intent_type,
    count(*) AS total_count,
    date_trunc('month'::text, created_at) AS month
   FROM public.intent_usage_logs
  WHERE (created_at >= date_trunc('month'::text, (CURRENT_DATE)::timestamp with time zone))
  GROUP BY intent_type, (date_trunc('month'::text, created_at));


--
-- Name: intent_usage_yearly; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.intent_usage_yearly AS
 SELECT intent_type,
    count(*) AS total_count,
    date_trunc('year'::text, created_at) AS year
   FROM public.intent_usage_logs
  WHERE (created_at >= date_trunc('year'::text, (CURRENT_DATE)::timestamp with time zone))
  GROUP BY intent_type, (date_trunc('year'::text, created_at));


--
-- Name: investor_flows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.investor_flows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    stake_id uuid NOT NULL,
    kind text NOT NULL,
    amount numeric(15,2) NOT NULL,
    flow_date date DEFAULT CURRENT_DATE NOT NULL,
    project_id uuid,
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT investor_flows_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT investor_flows_kind_check CHECK ((kind = ANY (ARRAY['contribution'::text, 'loan'::text, 'payout'::text, 'loan_repayment'::text])))
);


--
-- Name: investor_stakes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.investor_stakes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id text,
    name text NOT NULL,
    email text,
    share_pct numeric(7,4),
    role_label text,
    responsibility text,
    panel_access boolean DEFAULT true NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: invoice_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    color text DEFAULT 'slate'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    cost_spread text,
    spread_months smallint,
    CONSTRAINT invoice_categories_cost_spread_check CHECK (((cost_spread IS NULL) OR (cost_spread = ANY (ARRAY['one_time'::text, 'monthly'::text, 'spread'::text])))),
    CONSTRAINT invoice_categories_name_check CHECK ((length(btrim(name)) > 0)),
    CONSTRAINT invoice_categories_spread_months_check CHECK (((spread_months IS NULL) OR ((spread_months >= 1) AND (spread_months <= 60))))
);


--
-- Name: invoice_contractors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_contractors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    nip text,
    tax_id text,
    address text,
    postal_code text,
    city text,
    country text DEFAULT 'UA'::text NOT NULL,
    email text,
    phone text,
    source text DEFAULT 'import'::text NOT NULL,
    batch_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: invoice_counters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_counters (
    company_id text NOT NULL,
    series text NOT NULL,
    period text NOT NULL,
    last_number integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: invoice_deductions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_deductions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    invoice_id uuid,
    ksef_invoice_id uuid,
    contract_id uuid,
    kind text NOT NULL,
    label text NOT NULL,
    amount numeric(15,2) NOT NULL,
    due_date date,
    payment_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT invoice_deductions_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT invoice_deductions_kind_check CHECK ((kind = ANY (ARRAY['retention_short'::text, 'retention_long'::text, 'cost'::text, 'other'::text]))),
    CONSTRAINT invoice_deductions_one_invoice CHECK ((num_nonnulls(invoice_id, ksef_invoice_id) = 1))
);


--
-- Name: invoice_emails; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_emails (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    invoice_id uuid,
    kind text DEFAULT 'invoice'::text NOT NULL,
    to_email text NOT NULL,
    cc text,
    subject text NOT NULL,
    body text,
    status text DEFAULT 'sent'::text NOT NULL,
    provider_id text,
    error text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT invoice_emails_kind_check CHECK ((kind = ANY (ARRAY['invoice'::text, 'reminder'::text, 'demand'::text]))),
    CONSTRAINT invoice_emails_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'failed'::text])))
);


--
-- Name: invoice_line_allocations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_line_allocations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    invoice_id uuid NOT NULL,
    line_no integer NOT NULL,
    name text DEFAULT ''::text NOT NULL,
    quantity text,
    unit text,
    vat_rate text,
    net_amount numeric(15,2) DEFAULT 0 NOT NULL,
    gross_amount numeric(15,2) DEFAULT 0 NOT NULL,
    project_id uuid,
    category_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    scope_id uuid
);


--
-- Name: invoice_numbering_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_numbering_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    trigger text DEFAULT 'manual'::text NOT NULL,
    checked_at timestamp with time zone DEFAULT now() NOT NULL,
    invoices integer DEFAULT 0 NOT NULL,
    gap_count integer DEFAULT 0 NOT NULL,
    duplicate_count integer DEFAULT 0 NOT NULL,
    possible_count integer DEFAULT 0 NOT NULL,
    finding_keys text[] DEFAULT '{}'::text[] NOT NULL,
    new_keys text[] DEFAULT '{}'::text[] NOT NULL,
    result jsonb DEFAULT '{}'::jsonb NOT NULL,
    notified_at timestamp with time zone,
    created_by text,
    CONSTRAINT invoice_numbering_checks_trigger_check CHECK ((trigger = ANY (ARRAY['ksef'::text, 'import'::text, 'file'::text, 'manual'::text])))
);


--
-- Name: invoice_numbering_dismissed; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_numbering_dismissed (
    company_id text NOT NULL,
    item_key text NOT NULL,
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: invoice_print_logos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_print_logos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    hash text NOT NULL,
    logo_data text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: invoice_products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_products (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    kind text DEFAULT 'service'::text NOT NULL,
    unit text DEFAULT 'szt.'::text NOT NULL,
    net_price numeric(18,4) DEFAULT 0 NOT NULL,
    vat_rate text DEFAULT '20'::text NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    pkwiu text,
    gtu text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    category text,
    description text,
    cost_base_material numeric(15,4),
    cost_aux_material numeric(15,4),
    cost_labor numeric(15,4),
    kit_id uuid,
    cost_labor_proposal boolean DEFAULT false NOT NULL,
    cost_labor_note text,
    department_id uuid,
    department_ai boolean DEFAULT false NOT NULL,
    CONSTRAINT invoice_products_kind_check CHECK ((kind = ANY (ARRAY['product'::text, 'service'::text])))
);


--
-- Name: invoice_relations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_relations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    invoice_id uuid NOT NULL,
    related_invoice_id uuid NOT NULL,
    amount numeric(14,2),
    days_late integer,
    description text,
    source text DEFAULT 'auto'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT invoice_relations_not_self CHECK ((invoice_id <> related_invoice_id)),
    CONSTRAINT invoice_relations_source_check CHECK ((source = ANY (ARRAY['auto'::text, 'manual'::text])))
);


--
-- Name: invoice_scopes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_scopes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    color text DEFAULT 'slate'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    archived_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT invoice_scopes_name_check CHECK ((length(btrim(name)) > 0))
);


--
-- Name: invoice_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_settings (
    company_id text NOT NULL,
    number_pattern text DEFAULT '{NR}/{MM}/{RRRR}'::text NOT NULL,
    number_reset text DEFAULT 'monthly'::text NOT NULL,
    correction_pattern text DEFAULT 'KOR/{NR}/{MM}/{RRRR}'::text NOT NULL,
    default_payment_days integer DEFAULT 14 NOT NULL,
    default_payment_method text DEFAULT 'transfer'::text NOT NULL,
    default_place_of_issue text,
    default_calc_from text DEFAULT 'net'::text NOT NULL,
    default_notes text,
    seller_email text,
    seller_phone text,
    seller_country text DEFAULT 'UA'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    logo_data text,
    email_subject text,
    email_body text,
    email_reply_to text,
    email_copy_to_self boolean DEFAULT false NOT NULL,
    reminders_enabled boolean DEFAULT false NOT NULL,
    reminder_before_days integer DEFAULT 3 NOT NULL,
    reminder_after_days integer[] DEFAULT '{1,7,14}'::integer[] NOT NULL,
    reminder_subject text,
    reminder_body text,
    jpk_period text DEFAULT 'M'::text NOT NULL,
    jpk_tax_office text,
    jpk_taxpayer_kind text DEFAULT 'company'::text NOT NULL,
    jpk_first_name text,
    jpk_last_name text,
    jpk_birth_date date,
    jpk_email text,
    jpk_phone text,
    jpk_tax_basis text DEFAULT 'sale'::text NOT NULL,
    bdo_number text,
    invoice_language text DEFAULT 'pl'::text NOT NULL,
    only_this_app boolean DEFAULT false NOT NULL,
    only_this_app_since date,
    eori_number text,
    CONSTRAINT invoice_settings_default_calc_from_check CHECK ((default_calc_from = ANY (ARRAY['net'::text, 'gross'::text]))),
    CONSTRAINT invoice_settings_default_payment_days_check CHECK (((default_payment_days >= 0) AND (default_payment_days <= 365))),
    CONSTRAINT invoice_settings_logo_data_check CHECK (((logo_data IS NULL) OR ((length(logo_data) <= 700000) AND (logo_data ~ '^data:image/(png|jpeg|webp);base64,'::text)))),
    CONSTRAINT invoice_settings_number_reset_check CHECK ((number_reset = ANY (ARRAY['monthly'::text, 'yearly'::text, 'never'::text])))
);


--
-- Name: invoice_stores; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_stores (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    color text DEFAULT 'slate'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    archived_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT invoice_stores_name_check CHECK ((length(btrim(name)) > 0))
);


--
-- Name: job_valuations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.job_valuations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    "position" text NOT NULL,
    skills smallint DEFAULT 1 NOT NULL,
    effort smallint DEFAULT 1 NOT NULL,
    responsibility smallint DEFAULT 1 NOT NULL,
    conditions smallint DEFAULT 1 NOT NULL,
    pay_from numeric(14,2),
    pay_to numeric(14,2),
    notes text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT job_valuations_conditions_check CHECK (((conditions >= 1) AND (conditions <= 5))),
    CONSTRAINT job_valuations_effort_check CHECK (((effort >= 1) AND (effort <= 5))),
    CONSTRAINT job_valuations_responsibility_check CHECK (((responsibility >= 1) AND (responsibility <= 5))),
    CONSTRAINT job_valuations_skills_check CHECK (((skills >= 1) AND (skills <= 5)))
);


--
-- Name: jpk_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jpk_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    variant text NOT NULL,
    year integer NOT NULL,
    month integer NOT NULL,
    purpose integer DEFAULT 1 NOT NULL,
    has_declaration boolean DEFAULT false NOT NULL,
    tax_due numeric(14,2) DEFAULT 0 NOT NULL,
    tax_deductible numeric(14,2) DEFAULT 0 NOT NULL,
    to_pay integer DEFAULT 0 NOT NULL,
    excess integer DEFAULT 0 NOT NULL,
    carry_over integer DEFAULT 0 NOT NULL,
    refund boolean DEFAULT false NOT NULL,
    sales_count integer DEFAULT 0 NOT NULL,
    purchase_count integer DEFAULT 0 NOT NULL,
    xml text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT jpk_files_month_check CHECK (((month >= 1) AND (month <= 12))),
    CONSTRAINT jpk_files_variant_check CHECK ((variant = ANY (ARRAY['M'::text, 'K'::text])))
);


--
-- Name: kpir_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kpir_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    entry_date date NOT NULL,
    doc_number text NOT NULL,
    ksef_number text,
    counterparty_nip text,
    counterparty_country text,
    counterparty_name text,
    counterparty_address text,
    description text NOT NULL,
    k7 numeric(15,2) DEFAULT 0 NOT NULL,
    k8 numeric(15,2) DEFAULT 0 NOT NULL,
    k10 numeric(15,2) DEFAULT 0 NOT NULL,
    k11 numeric(15,2) DEFAULT 0 NOT NULL,
    k12 numeric(15,2) DEFAULT 0 NOT NULL,
    k13 numeric(15,2) DEFAULT 0 NOT NULL,
    k15 numeric(15,2) DEFAULT 0 NOT NULL,
    k16 numeric(15,2) DEFAULT 0 NOT NULL,
    k16_desc text,
    notes text,
    ryczalt_rate numeric(5,2),
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT kpir_entries_doc_number_check CHECK ((length(btrim(doc_number)) > 0))
);


--
-- Name: kpir_inventories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kpir_inventories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    inventory_date date NOT NULL,
    amount numeric(15,2) DEFAULT 0 NOT NULL,
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: kpir_overrides; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kpir_overrides (
    company_id text NOT NULL,
    source_key text NOT NULL,
    excluded boolean DEFAULT false NOT NULL,
    ryczalt_rate numeric(5,2),
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ksef_auth_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ksef_auth_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id text NOT NULL,
    company_id text NOT NULL,
    nip text NOT NULL,
    status text DEFAULT 'pending'::text,
    challenge_data jsonb,
    ksef_session_token text,
    created_at timestamp with time zone DEFAULT now(),
    expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval),
    completed_at timestamp with time zone,
    error_message text,
    CONSTRAINT ksef_auth_sessions_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'authorized'::text, 'failed'::text, 'expired'::text])))
);


--
-- Name: ksef_credentials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ksef_credentials (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    company_id text,
    user_id text,
    user_name text,
    nip text,
    encrypted text NOT NULL,
    can_read boolean DEFAULT false NOT NULL,
    can_write boolean DEFAULT false NOT NULL,
    valid_until timestamp with time zone,
    consent_at timestamp with time zone,
    last_used_at timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    permissions text[],
    company_checks jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT ksef_credentials_kind_check CHECK ((kind = ANY (ARRAY['company_token'::text, 'accountant_cert'::text, 'user_token'::text])))
);


--
-- Name: ksef_error_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ksef_error_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid,
    organization_id uuid,
    nip text NOT NULL,
    endpoint text NOT NULL,
    http_status_code integer,
    ksef_error_code text,
    ksef_error_description text,
    ksef_error_details jsonb,
    retry_after integer,
    request_body text,
    response_body jsonb,
    environment text DEFAULT 'production'::text,
    created_at timestamp with time zone DEFAULT now(),
    resolved_at timestamp with time zone,
    is_resolved boolean DEFAULT false
);


--
-- Name: ksef_imported_invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ksef_imported_invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    ksef_number text NOT NULL,
    invoice_number text NOT NULL,
    issue_date date,
    invoicing_date timestamp with time zone,
    acquisition_date timestamp with time zone,
    permanent_storage_date timestamp with time zone,
    seller_nip text,
    seller_name text,
    buyer_identifier_type text,
    buyer_identifier_value text,
    buyer_nip text,
    buyer_name text,
    net_amount numeric(15,2) DEFAULT 0 NOT NULL,
    vat_amount numeric(15,2) DEFAULT 0 NOT NULL,
    gross_amount numeric(15,2) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'UAH'::text,
    invoicing_mode text,
    invoice_type text,
    form_code text,
    is_self_invoicing boolean DEFAULT false,
    has_attachment boolean DEFAULT false,
    invoice_hash text,
    subject_type text NOT NULL,
    status text DEFAULT 'imported'::text NOT NULL,
    notes text,
    tags text[],
    imported_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    review_status text DEFAULT 'new'::text NOT NULL,
    payment_status text DEFAULT 'unpaid'::text NOT NULL,
    paid_amount numeric(15,2),
    paid_at date,
    booking_type text DEFAULT 'none'::text NOT NULL,
    kpir_category text,
    booking_date date,
    booked_at timestamp with time zone,
    booked_by text,
    vat_deduction text,
    xml_content text,
    xml_downloaded_at timestamp with time zone,
    source text DEFAULT 'manual'::text NOT NULL,
    reviewed_by text,
    reviewed_at timestamp with time zone,
    project_id uuid,
    retention_amount numeric(15,2) DEFAULT 0 NOT NULL,
    retention_due_date date,
    retention_released_at date,
    category_id uuid,
    due_date date,
    due_date_checked_at timestamp with time zone,
    cost_split boolean DEFAULT false NOT NULL,
    cost_spread text,
    spread_months smallint,
    spread_start date,
    scope_id uuid,
    vehicle_id uuid,
    store_id uuid,
    import_batch_id uuid,
    category_ai boolean DEFAULT false NOT NULL,
    category_ai_checked_at timestamp with time zone,
    payment_method text,
    refund_status text,
    xml_error text,
    xml_error_at timestamp with time zone,
    xml_attempts smallint DEFAULT 0 NOT NULL,
    lease_id uuid,
    exchange_rate numeric(12,6),
    exchange_rate_date date,
    exchange_rate_table text,
    exchange_rate_source text,
    vat_in_pln boolean DEFAULT false NOT NULL,
    origin text DEFAULT 'ksef'::text NOT NULL,
    document_id uuid,
    project_ai boolean DEFAULT false NOT NULL,
    ai_description text,
    description_status text,
    suggested_project_id uuid,
    submitted_by text,
    described_by text,
    described_at timestamp with time zone,
    ksef_role text,
    approval_path_id uuid,
    approval_step integer,
    approval_status text,
    refund_to text,
    refunded_at date,
    photo_review_status text,
    photo_reviewed_at timestamp with time zone,
    photo_reviewed_by text,
    wz_numbers text[],
    wz_scanned_at timestamp with time zone,
    wz_applied_at timestamp with time zone,
    sale_date date,
    offset_amount numeric(15,2) DEFAULT 0 NOT NULL,
    offset_date date,
    offset_doc text,
    related_invoice_id uuid,
    related_invoice_set_at timestamp with time zone,
    misk_sales_invoice_id uuid,
    misk_seller_company_id text,
    category_source text,
    private_status text,
    private_by text,
    private_marked_at timestamp with time zone,
    private_marked_by text,
    private_settled_at date,
    net_pln numeric GENERATED ALWAYS AS (
CASE
    WHEN (COALESCE(currency, 'UAH'::text) = 'UAH'::text) THEN net_amount
    ELSE round((COALESCE(net_amount, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2)
END) STORED,
    vat_pln numeric GENERATED ALWAYS AS (
CASE
    WHEN ((COALESCE(currency, 'UAH'::text) = 'UAH'::text) OR vat_in_pln) THEN vat_amount
    ELSE round((COALESCE(vat_amount, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2)
END) STORED,
    gross_pln numeric GENERATED ALWAYS AS (
CASE
    WHEN (COALESCE(currency, 'UAH'::text) = 'UAH'::text) THEN gross_amount
    WHEN vat_in_pln THEN (round((COALESCE(net_amount, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2) + COALESCE(vat_amount, (0)::numeric))
    ELSE round((COALESCE(gross_amount, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2)
END) STORED,
    CONSTRAINT ksef_imported_invoices_booking_type_check CHECK ((booking_type = ANY (ARRAY['none'::text, 'cost'::text, 'revenue'::text]))),
    CONSTRAINT ksef_imported_invoices_cost_spread_check CHECK (((cost_spread IS NULL) OR (cost_spread = ANY (ARRAY['one_time'::text, 'monthly'::text, 'spread'::text])))),
    CONSTRAINT ksef_imported_invoices_description_status_check CHECK (((description_status IS NULL) OR (description_status = ANY (ARRAY['to_describe'::text, 'described'::text])))),
    CONSTRAINT ksef_imported_invoices_ksef_role_check CHECK (((ksef_role IS NULL) OR (ksef_role = ANY (ARRAY['Subject3'::text, 'SubjectAuthorized'::text])))),
    CONSTRAINT ksef_imported_invoices_origin_check CHECK ((origin = ANY (ARRAY['ksef'::text, 'photo'::text, 'misk'::text]))),
    CONSTRAINT ksef_imported_invoices_payment_status_check CHECK ((payment_status = ANY (ARRAY['unpaid'::text, 'partial'::text, 'paid'::text, 'transfer_ordered'::text]))),
    CONSTRAINT ksef_imported_invoices_photo_review_status_check CHECK (((photo_review_status IS NULL) OR (photo_review_status = ANY (ARRAY['pending'::text, 'approved'::text])))),
    CONSTRAINT ksef_imported_invoices_private_by_check CHECK (((private_by IS NULL) OR (private_by ~ '^[uewp]:[A-Za-z0-9_-]{1,64}$'::text))),
    CONSTRAINT ksef_imported_invoices_private_status_check CHECK (((private_status IS NULL) OR (private_status = ANY (ARRAY['owed'::text, 'settled'::text])))),
    CONSTRAINT ksef_imported_invoices_refund_to_check CHECK (((refund_to IS NULL) OR (refund_to ~ '^[uewp]:[A-Za-z0-9_-]{1,64}$'::text))),
    CONSTRAINT ksef_imported_invoices_review_status_check CHECK ((review_status = ANY (ARRAY['new'::text, 'accepted'::text, 'to_clarify'::text, 'rejected'::text, 'hidden'::text]))),
    CONSTRAINT ksef_imported_invoices_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'auto'::text]))),
    CONSTRAINT ksef_imported_invoices_spread_months_check CHECK (((spread_months IS NULL) OR ((spread_months >= 1) AND (spread_months <= 60)))),
    CONSTRAINT ksef_imported_invoices_status_check CHECK ((status = ANY (ARRAY['imported'::text, 'processed'::text, 'exported'::text]))),
    CONSTRAINT ksef_imported_invoices_subject_type_check CHECK ((subject_type = ANY (ARRAY['Subject1'::text, 'Subject2'::text, 'Subject3'::text, 'SubjectAuthorized'::text])))
);


--
-- Name: ksef_integrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ksef_integrations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    nip text NOT NULL,
    enabled boolean DEFAULT false,
    environment text DEFAULT 'production'::text,
    auth_method text DEFAULT 'token'::text,
    encrypted_token text,
    encrypted_certificate_reference text,
    can_receive_invoices boolean DEFAULT true,
    can_send_invoices boolean DEFAULT false,
    connection_status text DEFAULT 'not_connected'::text,
    last_verified_at timestamp with time zone,
    last_sync_at timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    certificate_status text DEFAULT 'brak'::text,
    certificate_requested_at timestamp with time zone,
    certificate_valid_from timestamp with time zone,
    certificate_valid_to timestamp with time zone,
    encrypted_private_key_reference text,
    last_connection_test_at timestamp with time zone,
    last_connection_test_status text,
    last_status_check_at timestamp with time zone,
    last_permission_check_details jsonb,
    ksef_session_reference text,
    ksef_response_at timestamp with time zone,
    ksef_account_id text,
    authorization_id text,
    permissions_saved_at timestamp with time zone,
    read_permission_reference text,
    write_permission_reference text,
    last_status_message text,
    access_token text,
    refresh_token text,
    token_valid_until timestamp with time zone,
    auto_sync_enabled boolean DEFAULT true NOT NULL,
    auto_sync_days_back integer DEFAULT 7 NOT NULL,
    last_auto_sync_at timestamp with time zone,
    last_auto_sync_status text,
    last_auto_sync_message text,
    sync_subject_types text[],
    sync_start_date date,
    CONSTRAINT ksef_integrations_auth_method_check CHECK ((auth_method = ANY (ARRAY['token'::text, 'certificate'::text, 'accountant_authorization'::text]))),
    CONSTRAINT ksef_integrations_certificate_status_check CHECK ((certificate_status = ANY (ARRAY['brak'::text, 'wnioskowany'::text, 'aktywny'::text, 'wygasły'::text, 'unieważniony'::text, 'błąd'::text]))),
    CONSTRAINT ksef_integrations_connection_status_check CHECK ((connection_status = ANY (ARRAY['not_connected'::text, 'not_configured'::text, 'waiting_for_permissions'::text, 'backend_not_configured'::text, 'connected'::text, 'permissions_granted'::text, 'auth_error'::text, 'no_permission'::text, 'sync_error'::text, 'disconnected'::text, 'test_mode'::text]))),
    CONSTRAINT ksef_integrations_environment_check CHECK ((environment = ANY (ARRAY['test'::text, 'production'::text]))),
    CONSTRAINT ksef_integrations_last_connection_test_status_check CHECK (((last_connection_test_status IS NULL) OR (last_connection_test_status = ANY (ARRAY['success'::text, 'failed'::text, 'pending'::text]))))
);


--
-- Name: ksef_send_passes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ksef_send_passes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id text NOT NULL,
    user_name text,
    granted_by text,
    granted_by_name text,
    reason text,
    valid_until timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    revoked_by_name text,
    used_count integer DEFAULT 0 NOT NULL,
    last_used_at timestamp with time zone
);


--
-- Name: ksef_sync_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ksef_sync_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    trigger text DEFAULT 'cron'::text NOT NULL,
    triggered_by text,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    status text DEFAULT 'running'::text NOT NULL,
    date_from timestamp with time zone,
    date_to timestamp with time zone,
    fetched_count integer DEFAULT 0 NOT NULL,
    created_count integer DEFAULT 0 NOT NULL,
    message text,
    CONSTRAINT ksef_sync_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'ok'::text, 'partial'::text, 'error'::text]))),
    CONSTRAINT ksef_sync_runs_trigger_check CHECK ((trigger = ANY (ARRAY['cron'::text, 'manual'::text])))
);


--
-- Name: ksef_xml_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ksef_xml_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    trigger text DEFAULT 'manual'::text NOT NULL,
    status text DEFAULT 'running'::text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    hop integer DEFAULT 0 NOT NULL,
    total_at_start integer DEFAULT 0 NOT NULL,
    downloaded integer DEFAULT 0 NOT NULL,
    failed integer DEFAULT 0 NOT NULL,
    current_company_id uuid,
    message text,
    companies jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: late_document_alerts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.late_document_alerts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    document_id uuid,
    kind text NOT NULL,
    invoice_id uuid,
    doc_label text NOT NULL,
    month text NOT NULL,
    reasons jsonb DEFAULT '[]'::jsonb NOT NULL,
    vat_delta numeric(14,2) DEFAULT 0 NOT NULL,
    revenue_delta numeric(14,2) DEFAULT 0 NOT NULL,
    cost_delta numeric(14,2) DEFAULT 0 NOT NULL,
    tax_delta numeric(14,2) DEFAULT 0 NOT NULL,
    tax_label text,
    options jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    decision text,
    decision_note text,
    decided_by text,
    decided_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT late_document_alerts_kind_check CHECK ((kind = ANY (ARRAY['sale'::text, 'purchase'::text]))),
    CONSTRAINT late_document_alerts_status_check CHECK ((status = ANY (ARRAY['open'::text, 'resolved'::text])))
);


--
-- Name: leases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    subject_kind text DEFAULT 'vehicle'::text NOT NULL,
    subject_name text,
    vehicle_id uuid,
    fixed_asset_id uuid,
    lessor_name text NOT NULL,
    lessor_nip text,
    contract_number text,
    lease_type text DEFAULT 'operating'::text NOT NULL,
    start_date date,
    end_date date,
    installments_count integer,
    installment_net numeric(12,2),
    initial_payment_net numeric(12,2),
    buyout_net numeric(12,2),
    subject_value_net numeric(12,2),
    currency text DEFAULT 'UAH'::text NOT NULL,
    vat_deduction text DEFAULT '100'::text NOT NULL,
    car_category text,
    emission text,
    document_id uuid,
    bought_out_at date,
    notes text,
    end_reminder_sent_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT leases_car_category_check CHECK (((car_category IS NULL) OR (car_category = ANY (ARRAY['passenger'::text, 'truck'::text])))),
    CONSTRAINT leases_emission_check CHECK (((emission IS NULL) OR (emission = ANY (ARRAY['electric'::text, 'low'::text, 'other'::text])))),
    CONSTRAINT leases_installments_count_check CHECK (((installments_count IS NULL) OR ((installments_count >= 1) AND (installments_count <= 240)))),
    CONSTRAINT leases_lease_type_check CHECK ((lease_type = ANY (ARRAY['operating'::text, 'financial'::text]))),
    CONSTRAINT leases_lessor_name_check CHECK ((length(btrim(lessor_name)) > 0)),
    CONSTRAINT leases_subject_kind_check CHECK ((subject_kind = ANY (ARRAY['vehicle'::text, 'machine'::text, 'it'::text, 'other'::text]))),
    CONSTRAINT leases_vat_deduction_check CHECK ((vat_deduction = ANY (ARRAY['100'::text, '50'::text])))
);


--
-- Name: legal_params; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.legal_params (
    kind text NOT NULL,
    year integer NOT NULL,
    "values" jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mail_account_hidden; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_account_hidden (
    account_id uuid NOT NULL,
    user_id text NOT NULL,
    company_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mail_account_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_account_members (
    account_id uuid NOT NULL,
    user_id text NOT NULL,
    display_name text,
    signature text,
    added_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mail_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    email text NOT NULL,
    display_name text,
    label text,
    provider text NOT NULL,
    imap_host text,
    imap_port integer,
    imap_secure boolean,
    smtp_host text,
    smtp_port integer,
    smtp_secure boolean,
    username text,
    secret_sealed text,
    access_sealed text,
    token_expires_at timestamp with time zone,
    signature text,
    last_error text,
    last_used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_private boolean DEFAULT false NOT NULL,
    company_id text,
    CONSTRAINT mail_accounts_provider_check CHECK ((provider = ANY (ARRAY['imap'::text, 'microsoft'::text])))
);


--
-- Name: mail_misk_inbox_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_misk_inbox_access (
    company_id text NOT NULL,
    user_id text NOT NULL,
    allowed boolean NOT NULL,
    set_by text,
    set_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mail_user_prefs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_user_prefs (
    user_id text NOT NULL,
    prefs jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: message_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.message_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    message_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    company_id text NOT NULL,
    uploaded_by text,
    file_name text NOT NULL,
    file_path text NOT NULL,
    mime_type text,
    file_size bigint,
    needs_signature boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: message_signatures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.message_signatures (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    attachment_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    user_id text NOT NULL,
    status text NOT NULL,
    note text,
    signed_file_name text,
    signed_file_path text,
    ip_address text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT message_signatures_note_check CHECK (((note IS NULL) OR (char_length(note) <= 1000))),
    CONSTRAINT message_signatures_status_check CHECK ((status = ANY (ARRAY['signed'::text, 'rejected'::text])))
);


--
-- Name: message_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.message_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    body text NOT NULL,
    category text,
    variables text[],
    is_active boolean DEFAULT true,
    created_by_user_id text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT message_templates_category_check CHECK ((category = ANY (ARRAY['missing_docs'::text, 'reminder'::text, 'greeting'::text, 'thank_you'::text, 'custom'::text])))
);


--
-- Name: message_thread_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.message_thread_members (
    thread_id uuid NOT NULL,
    user_id text NOT NULL,
    last_read_at timestamp with time zone,
    added_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: message_threads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.message_threads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    subject text NOT NULL,
    created_by text,
    last_message_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    case_status text,
    case_channel text,
    client_user_id text,
    assigned_to text,
    taken_over_by text,
    taken_over_at timestamp with time zone,
    waiting_since timestamp with time zone,
    first_response_at timestamp with time zone,
    reminded_at timestamp with time zone,
    status_changed_at timestamp with time zone,
    closed_at timestamp with time zone,
    CONSTRAINT message_threads_case_channel_check CHECK (((case_channel IS NULL) OR (case_channel = ANY (ARRAY['whatsapp'::text, 'app'::text])))),
    CONSTRAINT message_threads_case_status_check CHECK (((case_status IS NULL) OR (case_status = ANY (ARRAY['new'::text, 'waiting_accountant'::text, 'in_progress'::text, 'answered'::text, 'closed'::text])))),
    CONSTRAINT message_threads_subject_check CHECK (((char_length(subject) >= 1) AND (char_length(subject) <= 200)))
);


--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    thread_id uuid NOT NULL,
    company_id text NOT NULL,
    sender_id text,
    body text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    reply_to_id uuid,
    author_kind text,
    channel text,
    internal boolean DEFAULT false NOT NULL,
    delivery text,
    ai_answer_id uuid,
    CONSTRAINT messages_author_kind_check CHECK (((author_kind IS NULL) OR (author_kind = ANY (ARRAY['client'::text, 'ai'::text, 'accountant'::text, 'system'::text])))),
    CONSTRAINT messages_body_check CHECK ((char_length(body) <= 10000)),
    CONSTRAINT messages_channel_check CHECK (((channel IS NULL) OR (channel = ANY (ARRAY['whatsapp'::text, 'app'::text]))))
);


--
-- Name: mf_submissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mf_submissions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    source text NOT NULL,
    source_id text NOT NULL,
    label text,
    env text DEFAULT 'prod'::text NOT NULL,
    method text NOT NULL,
    status text DEFAULT 'prepared'::text NOT NULL,
    file_name text NOT NULL,
    init_upload text NOT NULL,
    parts jsonb,
    reference_number text,
    status_code integer,
    status_text text,
    upo text,
    error text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mf_submissions_env_check CHECK ((env = ANY (ARRAY['prod'::text, 'test'::text]))),
    CONSTRAINT mf_submissions_method_check CHECK ((method = ANY (ARRAY['auth'::text, 'signature'::text]))),
    CONSTRAINT mf_submissions_status_check CHECK ((status = ANY (ARRAY['prepared'::text, 'sent'::text, 'done'::text, 'rejected'::text, 'error'::text])))
);


--
-- Name: misk_applied_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.misk_applied_migrations (
    filename text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL,
    how text NOT NULL,
    git_sha text,
    checksum text,
    CONSTRAINT misk_applied_migrations_how_check CHECK ((how = ANY (ARRAY['baseline'::text, 'auto'::text, 'marked'::text])))
);


--
-- Name: misk_invoice_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.misk_invoice_deliveries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sales_invoice_id uuid NOT NULL,
    seller_company_id text NOT NULL,
    buyer_company_id text NOT NULL,
    purchase_id uuid,
    status text DEFAULT 'delivered'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT misk_invoice_deliveries_status_check CHECK ((status = ANY (ARRAY['delivered'::text, 'linked'::text, 'removed'::text, 'cancelled'::text])))
);


--
-- Name: miska_action_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_action_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    company_id text,
    label text NOT NULL,
    undo jsonb,
    undone_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: miska_anomaly_dismissed; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_anomaly_dismissed (
    company_id text NOT NULL,
    key text NOT NULL,
    dismissed_by text,
    dismissed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: miska_chat_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_chat_history (
    user_id text NOT NULL,
    company_id text NOT NULL,
    messages jsonb DEFAULT '[]'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: miska_conversations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_conversations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    channel text NOT NULL,
    company_id text,
    company_name text,
    user_id text,
    user_name text,
    phone text,
    question text DEFAULT ''::text NOT NULL,
    answer text,
    route text,
    intent text,
    confidence integer,
    status text DEFAULT 'ok'::text NOT NULL,
    error text,
    response_ms integer,
    answered_at timestamp with time zone,
    has_media boolean DEFAULT false NOT NULL,
    whatsapp_message_id text,
    invoice_id text,
    model text,
    input_tokens integer,
    output_tokens integer,
    CONSTRAINT miska_conversations_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'app'::text]))),
    CONSTRAINT miska_conversations_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'pending'::text, 'error'::text])))
);


--
-- Name: miska_document_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_document_decisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    document_id uuid,
    user_id uuid,
    keys text[] NOT NULL,
    action text NOT NULL,
    target_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: miska_help_bubble; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_help_bubble (
    user_id text NOT NULL,
    shown_count integer DEFAULT 0 NOT NULL,
    last_shown_at timestamp with time zone,
    last_login_key text,
    answered_at timestamp with time zone,
    last_answer text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT miska_help_bubble_last_answer_check CHECK ((last_answer = ANY (ARRAY['chat'::text, 'dismiss'::text])))
);


--
-- Name: miska_knowledge; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_knowledge (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    question text NOT NULL,
    answer text NOT NULL,
    company_id text,
    source_answer_id uuid,
    active boolean DEFAULT true NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    status text DEFAULT 'published'::text NOT NULL,
    anonymized boolean DEFAULT false NOT NULL,
    proposed_by text,
    proposed_at timestamp with time zone,
    reviewed_by text,
    reviewed_at timestamp with time zone,
    CONSTRAINT miska_knowledge_answer_check CHECK (((char_length(answer) >= 2) AND (char_length(answer) <= 4000))),
    CONSTRAINT miska_knowledge_question_check CHECK (((char_length(question) >= 2) AND (char_length(question) <= 1000))),
    CONSTRAINT miska_knowledge_status_chk CHECK ((status = ANY (ARRAY['published'::text, 'proposed'::text, 'rejected'::text])))
);


--
-- Name: miska_learned_patterns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_learned_patterns (
    kind text NOT NULL,
    pattern_key text NOT NULL,
    value text NOT NULL,
    companies integer NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: miska_learning_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_learning_events (
    id bigint NOT NULL,
    company_id text NOT NULL,
    invoice_id uuid,
    kind text DEFAULT 'category'::text NOT NULL,
    source text,
    outcome text NOT NULL,
    proposed_value text,
    final_value text,
    seller_nip text,
    seller_name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT miska_learning_events_outcome_check CHECK ((outcome = ANY (ARRAY['proposed'::text, 'confirmed'::text, 'corrected'::text, 'manual'::text])))
);


--
-- Name: miska_learning_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.miska_learning_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: miska_learning_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.miska_learning_events_id_seq OWNED BY public.miska_learning_events.id;


--
-- Name: miska_reminders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_reminders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    company_id text,
    text text NOT NULL,
    remind_at timestamp with time zone NOT NULL,
    link text,
    status text DEFAULT 'pending'::text NOT NULL,
    channels jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    seen_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    kind text DEFAULT 'reminder'::text NOT NULL,
    CONSTRAINT miska_reminders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'cancelled'::text]))),
    CONSTRAINT miska_reminders_text_check CHECK (((char_length(text) >= 1) AND (char_length(text) <= 300)))
);


--
-- Name: miska_suggestions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_suggestions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text,
    company_id text,
    text text NOT NULL,
    quote text,
    kind text DEFAULT 'wish'::text NOT NULL,
    source text DEFAULT 'context'::text NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    solution text,
    admin_note text,
    notified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT miska_suggestions_kind_check CHECK ((kind = ANY (ARRAY['wish'::text, 'need'::text, 'problem'::text, 'help'::text]))),
    CONSTRAINT miska_suggestions_source_check CHECK ((source = ANY (ARRAY['context'::text, 'asked'::text]))),
    CONSTRAINT miska_suggestions_status_check CHECK ((status = ANY (ARRAY['new'::text, 'planned'::text, 'done'::text, 'rejected'::text, 'withdrawn'::text])))
);


--
-- Name: miska_user_prefs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.miska_user_prefs (
    user_id text NOT NULL,
    brief_enabled boolean DEFAULT false NOT NULL,
    brief_hour smallint DEFAULT 8 NOT NULL,
    brief_company_id text,
    brief_last_sent_on date,
    feedback_asked_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    memory jsonb DEFAULT '[]'::jsonb NOT NULL,
    ask_first boolean DEFAULT false NOT NULL,
    calendar_layout jsonb,
    CONSTRAINT miska_user_prefs_brief_hour_check CHECK (((brief_hour >= 5) AND (brief_hour <= 12)))
);


--
-- Name: month_closing_changes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.month_closing_changes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    closing_id uuid NOT NULL,
    company_id text NOT NULL,
    month text NOT NULL,
    item_key text NOT NULL,
    source text NOT NULL,
    kind text NOT NULL,
    label text NOT NULL,
    vat_delta numeric(14,2) DEFAULT 0 NOT NULL,
    income_delta numeric(14,2) DEFAULT 0 NOT NULL,
    tax_delta numeric(14,2) DEFAULT 0 NOT NULL,
    acknowledged_at timestamp with time zone,
    acknowledged_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT month_closing_changes_kind_check CHECK ((kind = ANY (ARRAY['added'::text, 'changed'::text, 'removed'::text])))
);


--
-- Name: month_closings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.month_closings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    month text NOT NULL,
    status text DEFAULT 'closed'::text NOT NULL,
    closed_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_by text,
    reopened_at timestamp with time zone,
    reopened_by text,
    snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    current_totals jsonb DEFAULT '{}'::jsonb NOT NULL,
    items jsonb DEFAULT '{}'::jsonb NOT NULL,
    last_check_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT month_closings_month_check CHECK ((month ~ '^\d{4}-\d{2}$'::text)),
    CONSTRAINT month_closings_status_check CHECK ((status = ANY (ARRAY['closed'::text, 'reopened'::text])))
);


--
-- Name: monthly_checklists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.monthly_checklists (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    month character varying(7) NOT NULL,
    month_status character varying(50) DEFAULT 'dokumenty_niekompletne'::character varying,
    client_confirmed_complete boolean DEFAULT false,
    client_confirmed_at timestamp with time zone,
    client_confirmed_by text,
    detected_missing_items jsonb DEFAULT '[]'::jsonb,
    accountant_notes text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT monthly_checklists_month_status_check CHECK (((month_status)::text = ANY (ARRAY[('dokumenty_niekompletne'::character varying)::text, ('oczekuje_na_klienta'::character varying)::text, ('dokumenty_przyjete'::character varying)::text, ('gotowe_do_ksiegowania'::character varying)::text, ('w_trakcie_ksiegowania'::character varying)::text, ('rozliczenie_gotowe'::character varying)::text, ('podatki_do_zaplaty'::character varying)::text, ('miesiac_zamkniety'::character varying)::text])))
);


--
-- Name: notification_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    sent_by_user_id text NOT NULL,
    sent_to_user_id text,
    month text NOT NULL,
    missing_documents jsonb NOT NULL,
    channel text NOT NULL,
    whatsapp_message_sid text,
    status text DEFAULT 'sent'::text,
    created_at timestamp with time zone DEFAULT now(),
    read_at timestamp with time zone,
    resolved_at timestamp with time zone,
    CONSTRAINT notification_history_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'panel'::text, 'both'::text]))),
    CONSTRAINT notification_history_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'delivered'::text, 'read'::text, 'resolved'::text, 'failed'::text])))
);


--
-- Name: offer_costing_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.offer_costing_settings (
    company_id text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    waste_pct numeric(7,2) DEFAULT 10 NOT NULL,
    overhead_pct numeric(7,2) DEFAULT 32 NOT NULL,
    profit_pct numeric(7,2) DEFAULT 15 NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: offer_item_synonyms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.offer_item_synonyms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    product_id uuid NOT NULL,
    phrase text NOT NULL,
    phrase_norm text NOT NULL,
    uses integer DEFAULT 1 NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: office_client_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.office_client_settings (
    company_id text NOT NULL,
    accountant_user_id text,
    hr_user_id text,
    tax_reminder_days integer,
    documents_reminder_day integer,
    documents_reminder_sent_month text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    monthly_fee numeric(12,2),
    CONSTRAINT office_client_settings_documents_reminder_day_check CHECK (((documents_reminder_day IS NULL) OR ((documents_reminder_day >= 1) AND (documents_reminder_day <= 28)))),
    CONSTRAINT office_client_settings_monthly_fee_check CHECK (((monthly_fee IS NULL) OR (monthly_fee >= (0)::numeric))),
    CONSTRAINT office_client_settings_tax_reminder_days_check CHECK (((tax_reminder_days IS NULL) OR ((tax_reminder_days >= 1) AND (tax_reminder_days <= 60))))
);


--
-- Name: office_commission_offices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.office_commission_offices (
    company_id text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    pct numeric(5,2),
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: office_commissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.office_commissions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    office_company_id text NOT NULL,
    client_company_id text,
    source_invoice_id uuid NOT NULL,
    source_number text,
    base_net numeric(14,2) NOT NULL,
    pct numeric(5,2) NOT NULL,
    amount numeric(14,2) NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    commission_invoice_id uuid,
    corrects_commission_id uuid,
    reason text DEFAULT 'invoice'::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT office_commissions_reason_check CHECK ((reason = ANY (ARRAY['invoice'::text, 'cancel'::text]))),
    CONSTRAINT office_commissions_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'issued'::text, 'draft'::text, 'error'::text, 'skipped'::text])))
);


--
-- Name: office_saved_views; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.office_saved_views (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    name text NOT NULL,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: office_staff_rates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.office_staff_rates (
    user_id text NOT NULL,
    hourly_cost numeric(10,2) NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT office_staff_rates_hourly_cost_check CHECK ((hourly_cost >= (0)::numeric))
);


--
-- Name: office_status_marks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.office_status_marks (
    company_id text NOT NULL,
    period text NOT NULL,
    kind text NOT NULL,
    status text NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT office_status_marks_kind_check CHECK ((kind = ANY (ARRAY['zus'::text, 'income'::text, 'vat'::text, 'upo'::text, 'annual'::text, 'docs'::text]))),
    CONSTRAINT office_status_marks_status_check CHECK ((status = ANY (ARRAY['todo'::text, 'in_progress'::text, 'done'::text, 'na'::text])))
);


--
-- Name: office_time_auto; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.office_time_auto (
    user_id text NOT NULL,
    company_id text NOT NULL,
    work_date date NOT NULL,
    seconds integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT office_time_auto_seconds_check CHECK (((seconds >= 0) AND (seconds <= 86400)))
);


--
-- Name: office_time_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.office_time_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    company_id text NOT NULL,
    work_date date NOT NULL,
    started_at timestamp with time zone,
    ended_at timestamp with time zone,
    minutes integer DEFAULT 0 NOT NULL,
    note text,
    source text DEFAULT 'manual'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT office_time_entries_minutes_check CHECK (((minutes >= 0) AND (minutes <= 1440))),
    CONSTRAINT office_time_entries_source_check CHECK ((source = ANY (ARRAY['timer'::text, 'manual'::text, 'activity'::text, 'meeting'::text, 'phone'::text])))
);


--
-- Name: office_time_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.office_time_settings (
    user_id text NOT NULL,
    min_hourly_rate numeric(10,2) DEFAULT 100 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    hidden_counters text[] DEFAULT '{}'::text[] NOT NULL,
    CONSTRAINT office_time_settings_min_hourly_rate_check CHECK ((min_hourly_rate >= (0)::numeric))
);


--
-- Name: onboarding_need_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.onboarding_need_groups (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    items_count integer DEFAULT 0 NOT NULL,
    groups jsonb DEFAULT '[]'::jsonb NOT NULL,
    model text
);


--
-- Name: onboarding_need_groups_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.onboarding_need_groups_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: onboarding_need_groups_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.onboarding_need_groups_id_seq OWNED BY public.onboarding_need_groups.id;


--
-- Name: payroll_ai_validations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payroll_ai_validations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    payroll_list_id uuid,
    validation_type text,
    severity text,
    message text,
    suggested_action text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: payroll_audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payroll_audit_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    payroll_list_id uuid,
    action text NOT NULL,
    entity_type text NOT NULL,
    changes jsonb,
    changed_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: payroll_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payroll_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    payroll_list_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    contract_id uuid,
    contract_type text DEFAULT 'employment_contract'::text NOT NULL,
    civil_law_type text,
    gross_salary numeric(12,2) DEFAULT 0 NOT NULL,
    bonuses numeric(12,2) DEFAULT 0 NOT NULL,
    other_earnings numeric(12,2) DEFAULT 0 NOT NULL,
    zus_employee numeric(12,2) DEFAULT 0 NOT NULL,
    zus_employer numeric(12,2) DEFAULT 0 NOT NULL,
    zus_ppk numeric(12,2) DEFAULT 0 NOT NULL,
    pit_tax numeric(12,2) DEFAULT 0 NOT NULL,
    pit_tax_advanced numeric(12,2) DEFAULT 0 NOT NULL,
    pfron_contribution numeric(12,2) DEFAULT 0 NOT NULL,
    health_insurance numeric(12,2) DEFAULT 0 NOT NULL,
    social_security numeric(12,2) DEFAULT 0 NOT NULL,
    other_deductions numeric(12,2) DEFAULT 0 NOT NULL,
    net_salary numeric(12,2) DEFAULT 0 NOT NULL,
    costs_amount numeric(12,2),
    status text DEFAULT 'draft'::text NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    details jsonb,
    CONSTRAINT payroll_entries_civil_law_type_check CHECK (((civil_law_type IS NULL) OR (civil_law_type = ANY (ARRAY['full_zus'::text, 'healthcare_only'::text, 'no_contributions'::text, 'student'::text, 'pensioner'::text, 'self_employed'::text, 'foreign'::text])))),
    CONSTRAINT payroll_entries_contract_type_check CHECK ((contract_type = ANY (ARRAY['employment_contract'::text, 'civil_law'::text, 'task_order'::text, 'b2b'::text]))),
    CONSTRAINT payroll_entries_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'calculated'::text, 'approved'::text, 'paid'::text, 'rejected'::text])))
);


--
-- Name: payroll_lists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payroll_lists (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    pay_period_start date NOT NULL,
    pay_period_end date NOT NULL,
    payment_date date,
    status text DEFAULT 'draft'::text NOT NULL,
    total_gross numeric(14,2) DEFAULT 0 NOT NULL,
    total_net numeric(14,2) DEFAULT 0 NOT NULL,
    total_company_contributions numeric(14,2) DEFAULT 0 NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payroll_lists_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'calculated'::text, 'ai_reviewed'::text, 'sent_to_client'::text, 'client_approved'::text, 'approved_by_accountant'::text, 'paid'::text, 'booked'::text, 'archived'::text])))
);


--
-- Name: person_overlap_scans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.person_overlap_scans (
    company_id text NOT NULL,
    scanned_at timestamp with time zone,
    full_scanned_at timestamp with time zone
);


--
-- Name: person_overlaps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.person_overlaps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text NOT NULL,
    person_kind text NOT NULL,
    person_id uuid NOT NULL,
    person_label text,
    other_key text NOT NULL,
    other_label text,
    other_nip text,
    match_kinds text[] DEFAULT '{}'::text[] NOT NULL,
    strength text DEFAULT 'likely'::text NOT NULL,
    invoice_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    invoice_total numeric(14,2) DEFAULT 0 NOT NULL,
    last_invoice_date date,
    status text DEFAULT 'open'::text NOT NULL,
    ok_note text,
    ok_by text,
    ok_by_name text,
    ok_at timestamp with time zone,
    notified_at timestamp with time zone,
    gone_at timestamp with time zone,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT person_overlaps_kind_check CHECK ((kind = ANY (ARRAY['invoice_seller'::text, 'duplicate'::text]))),
    CONSTRAINT person_overlaps_person_kind_check CHECK ((person_kind = ANY (ARRAY['attendance'::text, 'employee'::text]))),
    CONSTRAINT person_overlaps_status_check CHECK ((status = ANY (ARRAY['open'::text, 'ok'::text]))),
    CONSTRAINT person_overlaps_strength_check CHECK ((strength = ANY (ARRAY['sure'::text, 'likely'::text])))
);


--
-- Name: personal_access_grants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.personal_access_grants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_user_id text NOT NULL,
    advisor_email text NOT NULL,
    advisor_id uuid,
    advisor_name text,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT personal_access_grants_status_check CHECK ((status = ANY (ARRAY['active'::text, 'revoked'::text])))
);


--
-- Name: personal_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.personal_accounts (
    user_id text NOT NULL,
    first_name text,
    last_name text,
    tax_office text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: personal_ai_usage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.personal_ai_usage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    question text NOT NULL,
    question_norm text NOT NULL,
    answer text,
    repeated boolean DEFAULT false NOT NULL,
    model text,
    input_tokens integer,
    output_tokens integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: personal_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.personal_plans (
    user_id text NOT NULL,
    plan text DEFAULT 'free'::text NOT NULL,
    valid_until date,
    extra_questions integer DEFAULT 0 NOT NULL,
    requested_plan text,
    requested_at timestamp with time zone,
    note text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT personal_plans_extra_questions_check CHECK ((extra_questions >= 0)),
    CONSTRAINT personal_plans_plan_check CHECK ((plan = ANY (ARRAY['free'::text, 'pit'::text, 'plus'::text, 'doradca'::text]))),
    CONSTRAINT personal_plans_requested_plan_check CHECK (((requested_plan IS NULL) OR (requested_plan = ANY (ARRAY['pit'::text, 'plus'::text, 'doradca'::text]))))
);


--
-- Name: personal_tax_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.personal_tax_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    year integer,
    kind text DEFAULT 'INNE'::text NOT NULL,
    payer_name text,
    file_name text,
    file_path text,
    mime text,
    extracted jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT personal_tax_documents_kind_check CHECK ((kind = ANY (ARRAY['PIT-11'::text, 'PIT-11A'::text, 'PIT-8C'::text, 'PIT-40A'::text, 'IFT-1'::text, 'UPO'::text, 'ZEZNANIE'::text, 'INNE'::text]))),
    CONSTRAINT personal_tax_documents_year_check CHECK (((year IS NULL) OR ((year >= 2000) AND (year <= 2100))))
);


--
-- Name: phone_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.phone_claims (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    phone text NOT NULL,
    owner_user_id text NOT NULL,
    claimant_user_id text NOT NULL,
    source text,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    CONSTRAINT phone_claims_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'expired'::text])))
);


--
-- Name: phone_demo_backup_266; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.phone_demo_backup_266 (
    user_id text NOT NULL,
    phone text NOT NULL,
    saved_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: phone_verifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.phone_verifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    phone text NOT NULL,
    code text NOT NULL,
    requested_by text,
    expires_at timestamp with time zone NOT NULL,
    verified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: pit_declarations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pit_declarations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    payroll_list_id uuid,
    declaration_type text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    tax_year integer NOT NULL,
    employee_id uuid,
    gross_income numeric(14,2) DEFAULT 0 NOT NULL,
    tax_withheld numeric(14,2) DEFAULT 0 NOT NULL,
    document_url text,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pit_declarations_declaration_type_check CHECK ((declaration_type = ANY (ARRAY['pit_4r'::text, 'pit_11'::text, 'pit_8ar'::text])))
);


--
-- Name: pit_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pit_settings (
    company_id text NOT NULL,
    year integer NOT NULL,
    zus_variant text DEFAULT 'duzy'::text NOT NULL,
    zus_sickness boolean DEFAULT false NOT NULL,
    zus_base_override numeric(12,2),
    zus_accident_rate numeric(5,2),
    zus_deduct boolean DEFAULT true NOT NULL,
    settlement_period text DEFAULT 'monthly'::text NOT NULL,
    income_share numeric(5,2) DEFAULT 100 NOT NULL,
    loss_deduction numeric(15,2) DEFAULT 0 NOT NULL,
    ryczalt_default_rate numeric(5,2),
    kasowy_pit boolean DEFAULT false NOT NULL,
    inventory_start numeric(15,2),
    inventory_end numeric(15,2),
    owner_first_name text,
    owner_last_name text,
    owner_birth_date date,
    tax_office_code text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pit_settings_income_share_check CHECK (((income_share > (0)::numeric) AND (income_share <= (100)::numeric))),
    CONSTRAINT pit_settings_loss_deduction_check CHECK ((loss_deduction >= (0)::numeric)),
    CONSTRAINT pit_settings_settlement_period_check CHECK ((settlement_period = ANY (ARRAY['monthly'::text, 'quarterly'::text]))),
    CONSTRAINT pit_settings_tax_office_code_check CHECK (((tax_office_code IS NULL) OR (tax_office_code ~ '^\d{4}$'::text))),
    CONSTRAINT pit_settings_year_check CHECK (((year >= 2020) AND (year <= 2100))),
    CONSTRAINT pit_settings_zus_variant_check CHECK ((zus_variant = ANY (ARRAY['duzy'::text, 'preferencyjny'::text, 'ulga_na_start'::text, 'brak'::text])))
);


--
-- Name: pkd_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pkd_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    checked_at timestamp with time zone DEFAULT now() NOT NULL,
    trigger text DEFAULT 'manual'::text NOT NULL,
    checked_by text,
    period_from date,
    period_to date,
    services_count integer DEFAULT 0 NOT NULL,
    issues_count integer DEFAULT 0 NOT NULL,
    result jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT pkd_checks_trigger_check CHECK ((trigger = ANY (ARRAY['manual'::text, 'cron'::text])))
);


--
-- Name: planned_absences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.planned_absences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id text,
    person_name text NOT NULL,
    date_from date NOT NULL,
    date_to date NOT NULL,
    note text,
    source text DEFAULT 'form'::text NOT NULL,
    reminder_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT planned_absences_check CHECK ((date_to >= date_from)),
    CONSTRAINT planned_absences_note_check CHECK (((note IS NULL) OR (char_length(note) <= 500))),
    CONSTRAINT planned_absences_person_name_check CHECK (((char_length(person_name) >= 1) AND (char_length(person_name) <= 120))),
    CONSTRAINT planned_absences_source_check CHECK ((source = ANY (ARRAY['form'::text, 'miska'::text, 'whatsapp'::text])))
);


--
-- Name: privacy_consents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.privacy_consents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    policy_version text NOT NULL,
    accepted_at timestamp with time zone DEFAULT now() NOT NULL,
    ip text,
    user_agent text
);


--
-- Name: product_departments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_departments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    is_fallback boolean DEFAULT false NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: project_budget_alerts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_budget_alerts (
    project_id uuid NOT NULL,
    company_id text NOT NULL,
    state jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: project_budget_assignments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_budget_assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    project_id uuid NOT NULL,
    line_id uuid NOT NULL,
    cost_key text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_budget_assignments_cost_key_check CHECK ((cost_key ~ '^(inv|line|exp):[0-9a-fA-F-]{36}$'::text))
);


--
-- Name: project_budget_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_budget_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    source text DEFAULT 'manual'::text NOT NULL,
    category_id uuid,
    scope_id uuid,
    planned_amount numeric(15,2) DEFAULT 0 NOT NULL,
    actual_manual numeric(15,2),
    sale_amount numeric(15,2),
    quantity numeric(15,4),
    unit text,
    offer_id uuid,
    sort_order integer DEFAULT 0 NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    start_date date,
    end_date date,
    progress_pct numeric(5,2) DEFAULT 0 NOT NULL,
    responsible text,
    CONSTRAINT project_budget_lines_name_check CHECK ((length(btrim(name)) > 0)),
    CONSTRAINT project_budget_lines_planned_amount_check CHECK ((planned_amount >= (0)::numeric)),
    CONSTRAINT project_budget_lines_progress_check CHECK (((progress_pct >= (0)::numeric) AND (progress_pct <= (100)::numeric))),
    CONSTRAINT project_budget_lines_source_check CHECK ((source = ANY (ARRAY['category'::text, 'scope'::text, 'expenses'::text, 'journal'::text, 'labor'::text, 'manual'::text])))
);


--
-- Name: project_contracts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_contracts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    project_id uuid NOT NULL,
    counterparty_name text,
    counterparty_nip text,
    contract_number text,
    contract_date date,
    subject text,
    contract_value numeric(15,2),
    file_name text,
    storage_path text,
    mime_type text,
    size_bytes bigint,
    ai_status text DEFAULT 'none'::text NOT NULL,
    ai_note text,
    ai_read_at timestamp with time zone,
    retention_base text DEFAULT 'gross'::text NOT NULL,
    retention_short_percent numeric(5,2),
    retention_short_days integer,
    retention_short_text text,
    retention_short_due_date date,
    short_reminder_sent_at timestamp with time zone,
    retention_long_percent numeric(5,2),
    retention_long_months integer,
    retention_long_text text,
    deductions jsonb DEFAULT '[]'::jsonb NOT NULL,
    payment_days integer,
    other_terms text,
    status text DEFAULT 'draft'::text NOT NULL,
    confirmed_at timestamp with time zone,
    confirmed_by text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_contracts_ai_status_check CHECK ((ai_status = ANY (ARRAY['none'::text, 'ok'::text, 'to_verify'::text, 'failed'::text]))),
    CONSTRAINT project_contracts_payment_days_check CHECK (((payment_days IS NULL) OR (payment_days >= 0))),
    CONSTRAINT project_contracts_retention_base_check CHECK ((retention_base = ANY (ARRAY['gross'::text, 'net'::text]))),
    CONSTRAINT project_contracts_retention_long_months_check CHECK (((retention_long_months IS NULL) OR (retention_long_months >= 0))),
    CONSTRAINT project_contracts_retention_long_percent_check CHECK (((retention_long_percent IS NULL) OR ((retention_long_percent >= (0)::numeric) AND (retention_long_percent <= (100)::numeric)))),
    CONSTRAINT project_contracts_retention_short_days_check CHECK (((retention_short_days IS NULL) OR (retention_short_days >= 0))),
    CONSTRAINT project_contracts_retention_short_percent_check CHECK (((retention_short_percent IS NULL) OR ((retention_short_percent >= (0)::numeric) AND (retention_short_percent <= (100)::numeric)))),
    CONSTRAINT project_contracts_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'confirmed'::text])))
);


--
-- Name: project_diary_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_diary_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    project_id uuid NOT NULL,
    entry_date date DEFAULT CURRENT_DATE NOT NULL,
    kind text DEFAULT 'progress'::text NOT NULL,
    text text,
    files jsonb DEFAULT '[]'::jsonb NOT NULL,
    budget_line_id uuid,
    source text DEFAULT 'panel'::text NOT NULL,
    author_id text,
    author_name text,
    whatsapp_message_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_diary_entries_kind_check CHECK ((kind = ANY (ARRAY['progress'::text, 'problem'::text, 'delivery'::text, 'inspection'::text, 'note'::text]))),
    CONSTRAINT project_diary_entries_source_check CHECK ((source = ANY (ARRAY['panel'::text, 'whatsapp'::text, 'app'::text])))
);


--
-- Name: project_expenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_expenses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    company_id text NOT NULL,
    expense_date date DEFAULT CURRENT_DATE NOT NULL,
    title text NOT NULL,
    contractor text,
    payment_method text,
    amount numeric(14,2) NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_expenses_amount_check CHECK ((amount >= (0)::numeric)),
    CONSTRAINT project_expenses_payment_method_check CHECK ((payment_method = ANY (ARRAY['cash'::text, 'transfer'::text, 'card'::text, 'other'::text])))
);


--
-- Name: projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    buyer_name text,
    buyer_nip text,
    contract_number text,
    start_date date,
    end_date date,
    retention_percent numeric(5,2),
    reminder_years integer DEFAULT 0 NOT NULL,
    reminder_months integer DEFAULT 0 NOT NULL,
    retention_due_date date,
    reminder_sent_at timestamp with time zone,
    status text DEFAULT 'active'::text NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    off_books boolean DEFAULT false NOT NULL,
    budget_revenue numeric(15,2),
    budget_offer_id uuid,
    site_address text,
    CONSTRAINT projects_reminder_months_check CHECK ((reminder_months >= 0)),
    CONSTRAINT projects_reminder_years_check CHECK ((reminder_years >= 0)),
    CONSTRAINT projects_status_check CHECK ((status = ANY (ARRAY['active'::text, 'finished'::text, 'settled'::text])))
);


--
-- Name: protocol_project_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.protocol_project_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    writer_id uuid NOT NULL,
    project_name text NOT NULL,
    note text,
    status text DEFAULT 'pending'::text NOT NULL,
    project_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    decided_by text,
    CONSTRAINT protocol_project_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);


--
-- Name: protocol_writer_offers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.protocol_writer_offers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    token text,
    from_company_id text NOT NULL,
    from_user_id text NOT NULL,
    writer_name text NOT NULL,
    writer_email text,
    defaults jsonb DEFAULT '{}'::jsonb NOT NULL,
    target_name text,
    target_nip text,
    target_email text,
    note text,
    status text DEFAULT 'pending'::text NOT NULL,
    company_id text,
    writer_id uuid,
    accepted_by text,
    accepted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '30 days'::interval) NOT NULL,
    CONSTRAINT protocol_writer_offers_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'cancelled'::text])))
);


--
-- Name: protocol_writer_projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.protocol_writer_projects (
    writer_id uuid NOT NULL,
    project_id uuid NOT NULL,
    company_id text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: protocol_writers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.protocol_writers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id text,
    name text NOT NULL,
    email text,
    defaults jsonb DEFAULT '{}'::jsonb NOT NULL,
    token text,
    status text DEFAULT 'invited'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    accepted_at timestamp with time zone,
    CONSTRAINT protocol_writers_status_check CHECK ((status = ANY (ARRAY['invited'::text, 'active'::text, 'revoked'::text])))
);


--
-- Name: public_tender_marks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.public_tender_marks (
    company_id text NOT NULL,
    tender_id uuid NOT NULL,
    status text NOT NULL,
    created_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    offer_id uuid,
    files jsonb DEFAULT '[]'::jsonb NOT NULL,
    outcome text,
    our_price numeric(14,2),
    CONSTRAINT public_tender_marks_outcome_check CHECK ((outcome = ANY (ARRAY['won'::text, 'lost'::text, 'cancelled'::text]))),
    CONSTRAINT public_tender_marks_status_check CHECK ((status = ANY (ARRAY['watch'::text, 'bid'::text, 'hidden'::text])))
);


--
-- Name: public_tender_sync; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.public_tender_sync (
    source text NOT NULL,
    cursor_at timestamp with time zone,
    last_run_at timestamp with time zone,
    last_result jsonb
);


--
-- Name: public_tenders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.public_tenders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    source text NOT NULL,
    source_id text NOT NULL,
    kind text DEFAULT 'notice'::text NOT NULL,
    tender_id text,
    title text NOT NULL,
    description text,
    buyer_name text,
    buyer_city text,
    buyer_province text,
    buyer_nip text,
    order_type text,
    cpv_main text,
    cpv_codes text[] DEFAULT '{}'::text[] NOT NULL,
    category text,
    published_at timestamp with time zone NOT NULL,
    deadline_at timestamp with time zone,
    value_amount numeric(16,2),
    value_currency text,
    wadium_amount numeric(16,2),
    below_eu boolean,
    notice_url text,
    notice_pdf_url text,
    procedure_url text,
    submission_url text,
    documents jsonb DEFAULT '[]'::jsonb NOT NULL,
    result_status text,
    result_winner text,
    result_price numeric(16,2),
    result_offers integer,
    result_min_price numeric(16,2),
    result_max_price numeric(16,2),
    result_published_at timestamp with time zone,
    result_notice_url text,
    dedupe_key text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT public_tenders_kind_check CHECK ((kind = ANY (ARRAY['notice'::text, 'result'::text]))),
    CONSTRAINT public_tenders_source_check CHECK ((source = ANY (ARRAY['bzp'::text, 'ted'::text])))
);


--
-- Name: purchase_invoice_payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_invoice_payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    ksef_invoice_id uuid NOT NULL,
    bank_transaction_id uuid,
    amount numeric(15,2) NOT NULL,
    payment_date date DEFAULT CURRENT_DATE NOT NULL,
    split_payment boolean DEFAULT false NOT NULL,
    vat_amount numeric(15,2),
    source text DEFAULT 'bank_file'::text NOT NULL,
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT purchase_invoice_payments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT purchase_invoice_payments_source_check CHECK ((source = ANY (ARRAY['bank_file'::text, 'bank_api'::text, 'manual'::text, 'prepaid'::text])))
);


--
-- Name: purchase_notices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_notices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    user_id text,
    user_name text,
    channel text DEFAULT 'whatsapp'::text NOT NULL,
    voice_message_ids text[] DEFAULT '{}'::text[] NOT NULL,
    transcript text DEFAULT ''::text NOT NULL,
    seller text,
    gross_amount numeric(15,2),
    currency text,
    purchase_date date DEFAULT CURRENT_DATE NOT NULL,
    project_id uuid,
    project_text text,
    splits jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    invoice_id uuid,
    matched_auto boolean DEFAULT false NOT NULL,
    matched_at timestamp with time zone,
    matched_by text,
    match_note text,
    applied jsonb,
    rejected_invoice_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    reminded_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT purchase_notices_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'app'::text]))),
    CONSTRAINT purchase_notices_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'suggested'::text, 'matched'::text, 'cancelled'::text])))
);


--
-- Name: push_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_subscriptions (
    id bigint NOT NULL,
    user_id text NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone
);


--
-- Name: push_subscriptions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.push_subscriptions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: push_subscriptions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.push_subscriptions_id_seq OWNED BY public.push_subscriptions.id;


--
-- Name: received_delivery_note_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.received_delivery_note_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    note_id uuid NOT NULL,
    company_id text NOT NULL,
    line_no integer NOT NULL,
    name text DEFAULT ''::text NOT NULL,
    quantity numeric(15,4),
    unit text,
    project_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: received_delivery_notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.received_delivery_notes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    number text NOT NULL,
    number_key text NOT NULL,
    issue_date date,
    supplier_name text,
    supplier_nip text,
    notes text,
    file_path text,
    file_name text,
    mime_type text,
    invoice_id uuid,
    matched_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: record_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.record_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    target_type text NOT NULL,
    target_id uuid NOT NULL,
    visibility text DEFAULT 'client'::text NOT NULL,
    body text NOT NULL,
    author_id text,
    author_name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    tag text,
    CONSTRAINT record_comments_target_type_check CHECK ((target_type = ANY (ARRAY['ksef'::text, 'sale'::text, 'document'::text, 'bank_tx'::text]))),
    CONSTRAINT record_comments_visibility_check CHECK ((visibility = ANY (ARRAY['client'::text, 'internal'::text])))
);


--
-- Name: recurring_invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recurring_invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    template_invoice_id uuid,
    name text NOT NULL,
    frequency text DEFAULT 'monthly'::text NOT NULL,
    interval_count integer DEFAULT 1 NOT NULL,
    next_run date NOT NULL,
    anchor_day integer,
    end_date date,
    max_count integer,
    generated_count integer DEFAULT 0 NOT NULL,
    sale_date_mode text DEFAULT 'issue'::text NOT NULL,
    payment_days integer DEFAULT 14 NOT NULL,
    auto_issue boolean DEFAULT true NOT NULL,
    auto_ksef boolean DEFAULT false NOT NULL,
    auto_email boolean DEFAULT false NOT NULL,
    active boolean DEFAULT true NOT NULL,
    last_run_at timestamp with time zone,
    last_invoice_id uuid,
    last_error text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    usage_company_id text,
    usage_items text[] DEFAULT '{}'::text[] NOT NULL,
    buyer_company_id text,
    service_items jsonb,
    buyer_email text,
    service_exemption_basis text,
    CONSTRAINT recurring_invoices_frequency_check CHECK ((frequency = ANY (ARRAY['weekly'::text, 'monthly'::text, 'quarterly'::text, 'yearly'::text]))),
    CONSTRAINT recurring_invoices_interval_count_check CHECK (((interval_count >= 1) AND (interval_count <= 12))),
    CONSTRAINT recurring_invoices_sale_date_mode_check CHECK ((sale_date_mode = ANY (ARRAY['issue'::text, 'prev_month_end'::text, 'month_end'::text])))
);


--
-- Name: referral_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.referral_codes (
    user_id text,
    code text NOT NULL,
    credit_company_id text,
    l1_pct numeric(5,2),
    l2_pct numeric(5,2),
    blocked boolean DEFAULT false NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text,
    l3_pct numeric(5,2),
    partner_pct numeric(5,2),
    partner_months integer,
    partner_since date,
    CONSTRAINT referral_codes_partner_chk CHECK (((partner_pct IS NULL) OR ((partner_pct >= (0)::numeric) AND (partner_pct <= (50)::numeric) AND ((partner_months >= 1) AND (partner_months <= 120)))))
);


--
-- Name: referral_commissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.referral_commissions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    referral_id uuid NOT NULL,
    beneficiary_user_id text,
    level smallint NOT NULL,
    source_invoice_id uuid NOT NULL,
    source_month text NOT NULL,
    base_net numeric(14,2) NOT NULL,
    pct numeric(5,2) NOT NULL,
    amount numeric(14,2) NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    status text DEFAULT 'accrued'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    beneficiary_code_id uuid,
    CONSTRAINT referral_commissions_level_check CHECK ((level = ANY (ARRAY[1, 2, 3]))),
    CONSTRAINT referral_commissions_status_check CHECK ((status = ANY (ARRAY['accrued'::text, 'reversed'::text])))
);


--
-- Name: referral_invoice_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.referral_invoice_lines (
    invoice_id uuid NOT NULL,
    kind text NOT NULL,
    user_id text,
    amount_net numeric(14,2) NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    code_id uuid,
    CONSTRAINT referral_invoice_lines_kind_check CHECK ((kind = ANY (ARRAY['discount'::text, 'credit'::text])))
);


--
-- Name: referrals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.referrals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    referrer_user_id text,
    level2_user_id text,
    referred_user_id text,
    referred_company_id text,
    referred_nip text,
    referred_kind text DEFAULT 'company'::text NOT NULL,
    discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    block_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    referrer_code_id uuid,
    level2_code_id uuid,
    level3_code_id uuid,
    source text DEFAULT 'link'::text NOT NULL,
    CONSTRAINT referrals_kind_check CHECK ((referred_kind = ANY (ARRAY['company'::text, 'office'::text]))),
    CONSTRAINT referrals_status_check CHECK ((status = ANY (ARRAY['active'::text, 'blocked'::text])))
);


--
-- Name: sales_invoice_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sales_invoice_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    invoice_id uuid,
    ksef_invoice_id uuid,
    kind text DEFAULT 'work_protocol'::text NOT NULL,
    file_name text NOT NULL,
    storage_path text NOT NULL,
    mime_type text,
    size_bytes bigint,
    uploaded_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sales_invoice_attachments_kind_check CHECK ((kind = ANY (ARRAY['work_protocol'::text, 'other'::text]))),
    CONSTRAINT sales_invoice_attachments_one_invoice CHECK ((num_nonnulls(invoice_id, ksef_invoice_id) = 1))
);


--
-- Name: sales_invoice_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sales_invoice_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    invoice_id uuid NOT NULL,
    "position" integer DEFAULT 1 NOT NULL,
    is_before boolean DEFAULT false NOT NULL,
    product_id uuid,
    name text NOT NULL,
    pkwiu text,
    gtu text,
    unit text DEFAULT 'szt.'::text NOT NULL,
    quantity numeric(18,6) DEFAULT 1 NOT NULL,
    unit_price numeric(18,4) DEFAULT 0 NOT NULL,
    discount_pct numeric(7,4) DEFAULT 0 NOT NULL,
    vat_rate text DEFAULT '20'::text NOT NULL,
    net numeric(15,2) DEFAULT 0 NOT NULL,
    vat numeric(15,2) DEFAULT 0 NOT NULL,
    gross numeric(15,2) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: sales_invoice_payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sales_invoice_payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    invoice_id uuid,
    ksef_invoice_id uuid,
    amount numeric(15,2) NOT NULL,
    payment_date date DEFAULT CURRENT_DATE NOT NULL,
    method text DEFAULT 'transfer'::text NOT NULL,
    kind text DEFAULT 'payment'::text NOT NULL,
    note text,
    source text DEFAULT 'manual'::text NOT NULL,
    bank_transaction_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_invoice_id uuid,
    import_batch_id uuid,
    exchange_rate numeric(12,6),
    exchange_rate_date date,
    exchange_rate_table text,
    offset_doc text,
    CONSTRAINT sales_invoice_payments_amount_check CHECK ((amount <> (0)::numeric)),
    CONSTRAINT sales_invoice_payments_kind_check CHECK ((kind = ANY (ARRAY['payment'::text, 'retention_release'::text]))),
    CONSTRAINT sales_invoice_payments_method_check CHECK ((method = ANY (ARRAY['transfer'::text, 'cash'::text, 'card'::text, 'compensation'::text, 'other'::text]))),
    CONSTRAINT sales_invoice_payments_one_invoice CHECK ((num_nonnulls(invoice_id, ksef_invoice_id, archived_invoice_id) = 1)),
    CONSTRAINT sales_invoice_payments_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'bank_file'::text, 'bank_api'::text, 'import'::text, 'payu'::text, 'paypal'::text, 'liqpay'::text, 'wayforpay'::text, 'prom'::text, 'rozetka'::text])))
);


--
-- Name: sales_invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sales_invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text DEFAULT 'VAT'::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    number text,
    number_seq integer,
    number_period text,
    issue_date date DEFAULT CURRENT_DATE NOT NULL,
    sale_date date,
    place_of_issue text,
    due_date date,
    payment_method text DEFAULT 'transfer'::text NOT NULL,
    payment_status text DEFAULT 'unpaid'::text NOT NULL,
    paid_amount numeric(15,2) DEFAULT 0 NOT NULL,
    bank_account_id uuid,
    bank_account text,
    currency text DEFAULT 'UAH'::text NOT NULL,
    exchange_rate numeric(12,6),
    exchange_rate_date date,
    exchange_rate_table text,
    calc_from text DEFAULT 'net'::text NOT NULL,
    seller jsonb DEFAULT '{}'::jsonb NOT NULL,
    buyer_id_type text DEFAULT 'NIP'::text NOT NULL,
    buyer_nip text,
    buyer_eu_code text,
    buyer_tax_id text,
    buyer_name text,
    buyer_address text,
    buyer_postal_code text,
    buyer_city text,
    buyer_country text DEFAULT 'UA'::text NOT NULL,
    buyer_email text,
    net_total numeric(15,2) DEFAULT 0 NOT NULL,
    vat_total numeric(15,2) DEFAULT 0 NOT NULL,
    gross_total numeric(15,2) DEFAULT 0 NOT NULL,
    vat_total_pln numeric(15,2),
    vat_breakdown jsonb DEFAULT '[]'::jsonb NOT NULL,
    exemption_type text,
    exemption_basis text,
    split_payment boolean DEFAULT false NOT NULL,
    reverse_charge boolean DEFAULT false NOT NULL,
    cash_method boolean DEFAULT false NOT NULL,
    notes text,
    corrected_invoice_id uuid,
    corrected_number text,
    corrected_issue_date date,
    corrected_ksef_number text,
    correction_type text,
    correction_reason text,
    ksef_status text DEFAULT 'not_sent'::text NOT NULL,
    ksef_number text,
    ksef_session_ref text,
    ksef_invoice_ref text,
    ksef_sent_at timestamp with time zone,
    ksef_accepted_at timestamp with time zone,
    ksef_error text,
    ksef_upo text,
    xml_content text,
    xml_hash text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    order_total numeric(15,2),
    advance_amount numeric(15,2),
    advance_invoices jsonb DEFAULT '[]'::jsonb NOT NULL,
    project_id uuid,
    retention_amount numeric(15,2) DEFAULT 0 NOT NULL,
    retention_due_date date,
    retention_released_at date,
    paid_at date,
    share_token text,
    last_emailed_at timestamp with time zone,
    last_reminder_at timestamp with time zone,
    reminders_sent integer DEFAULT 0 NOT NULL,
    reminders_disabled boolean DEFAULT false NOT NULL,
    recurring_id uuid,
    proforma_id uuid,
    converted_invoice_id uuid,
    self_billing boolean DEFAULT false NOT NULL,
    margin_procedure text,
    source_protocol jsonb,
    issuing_at timestamp with time zone,
    number_pattern text,
    number_series text,
    doc_language text DEFAULT 'pl'::text NOT NULL,
    issued_by text,
    created_via text,
    approval_path_id uuid,
    approval_step integer,
    approval_status text,
    contract_number text,
    contract_date date,
    order_number text,
    order_date date,
    buyer_eori text,
    oss_country text,
    third_parties jsonb DEFAULT '[]'::jsonb NOT NULL,
    oss_supply text,
    payment_link boolean DEFAULT false NOT NULL,
    print_template text,
    print_logo_id uuid,
    exchange_rate_source text,
    transaction_type text,
    vies_status text,
    vies_checked_at timestamp with time zone,
    vies_request_id text,
    vies_name text,
    vies_address text,
    classification_confirmed_at timestamp with time zone,
    classification_confirmed_by text,
    classification_fingerprint text,
    classification_requested_at timestamp with time zone,
    offset_amount numeric(15,2) DEFAULT 0 NOT NULL,
    net_pln numeric GENERATED ALWAYS AS (
CASE
    WHEN (COALESCE(currency, 'UAH'::text) = 'UAH'::text) THEN net_total
    ELSE round((COALESCE(net_total, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2)
END) STORED,
    vat_pln numeric GENERATED ALWAYS AS (
CASE
    WHEN (COALESCE(currency, 'UAH'::text) = 'UAH'::text) THEN vat_total
    ELSE COALESCE(vat_total_pln, round((COALESCE(vat_total, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2))
END) STORED,
    gross_pln numeric GENERATED ALWAYS AS (
CASE
    WHEN (COALESCE(currency, 'UAH'::text) = 'UAH'::text) THEN gross_total
    ELSE (round((COALESCE(net_total, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2) + COALESCE(vat_total_pln, round((COALESCE(vat_total, (0)::numeric) * COALESCE(exchange_rate, (1)::numeric)), 2)))
END) STORED,
    CONSTRAINT sales_invoices_buyer_id_type_check CHECK ((buyer_id_type = ANY (ARRAY['NIP'::text, 'UE'::text, 'OTHER'::text, 'NONE'::text]))),
    CONSTRAINT sales_invoices_calc_from_check CHECK ((calc_from = ANY (ARRAY['net'::text, 'gross'::text]))),
    CONSTRAINT sales_invoices_correction_type_check CHECK (((correction_type IS NULL) OR (correction_type = ANY (ARRAY['amount'::text, 'non_amount'::text])))),
    CONSTRAINT sales_invoices_kind_check CHECK ((kind = ANY (ARRAY['VAT'::text, 'KOR'::text, 'ZAL'::text, 'ROZ'::text, 'UPR'::text, 'KOR_ZAL'::text, 'KOR_ROZ'::text, 'PRO'::text]))),
    CONSTRAINT sales_invoices_ksef_status_check CHECK ((ksef_status = ANY (ARRAY['not_sent'::text, 'queued'::text, 'sending'::text, 'processing'::text, 'accepted'::text, 'rejected'::text, 'error'::text]))),
    CONSTRAINT sales_invoices_margin_procedure_chk CHECK (((margin_procedure IS NULL) OR (margin_procedure = ANY (ARRAY['travel'::text, 'used'::text, 'art'::text, 'antiques'::text])))),
    CONSTRAINT sales_invoices_oss_supply_check CHECK (((oss_supply IS NULL) OR (oss_supply = ANY (ARRAY['goods'::text, 'services'::text])))),
    CONSTRAINT sales_invoices_payment_status_check CHECK ((payment_status = ANY (ARRAY['unpaid'::text, 'partial'::text, 'paid'::text]))),
    CONSTRAINT sales_invoices_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'issued'::text, 'cancelled'::text]))),
    CONSTRAINT sales_invoices_transaction_type_check CHECK (((transaction_type IS NULL) OR (transaction_type = ANY (ARRAY['domestic'::text, 'wdt'::text, 'export'::text, 'services_eu'::text, 'services_non_eu'::text, 'domestic_rc'::text])))),
    CONSTRAINT sales_invoices_vies_status_check CHECK (((vies_status IS NULL) OR (vies_status = ANY (ARRAY['valid'::text, 'invalid'::text, 'unavailable'::text]))))
);


--
-- Name: sales_offers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sales_offers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    number text NOT NULL,
    number_seq integer NOT NULL,
    number_year integer NOT NULL,
    title text,
    status text DEFAULT 'draft'::text NOT NULL,
    issue_date date DEFAULT CURRENT_DATE NOT NULL,
    valid_until date,
    buyer_name text,
    buyer_nip text,
    buyer_address text,
    buyer_postal_code text,
    buyer_city text,
    buyer_email text,
    buyer_phone text,
    project_id uuid,
    currency text DEFAULT 'UAH'::text NOT NULL,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    net_total numeric(15,2) DEFAULT 0 NOT NULL,
    vat_total numeric(15,2) DEFAULT 0 NOT NULL,
    gross_total numeric(15,2) DEFAULT 0 NOT NULL,
    notes text,
    invoice_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    vehicle jsonb,
    costing jsonb,
    doc_kind text DEFAULT 'offer'::text NOT NULL,
    source_id uuid,
    CONSTRAINT sales_offers_doc_kind_check CHECK ((doc_kind = ANY (ARRAY['offer'::text, 'order'::text, 'delivery'::text]))),
    CONSTRAINT sales_offers_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'sent'::text, 'accepted'::text, 'rejected'::text])))
);


--
-- Name: shop_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shop_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    platform text NOT NULL,
    account_name text,
    external_account_id text,
    access_token_enc text,
    refresh_token_enc text,
    token_expires_at timestamp with time zone,
    client_id text,
    client_secret_enc text,
    sandbox boolean DEFAULT false NOT NULL,
    settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    sync_from date,
    last_sync_at timestamp with time zone,
    last_error text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: shop_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shop_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    connection_id uuid,
    platform text NOT NULL,
    external_id text NOT NULL,
    order_date date NOT NULL,
    status text,
    buyer_login text,
    buyer_name text,
    buyer_email text,
    buyer_company text,
    buyer_nip text,
    buyer_address text,
    buyer_postal_code text,
    buyer_city text,
    buyer_country text,
    invoice_required boolean DEFAULT false NOT NULL,
    payment_id text,
    payment_provider text,
    payment_type text,
    paid_amount numeric(15,2),
    total numeric(15,2) DEFAULT 0 NOT NULL,
    delivery_cost numeric(15,2) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    marketplace text,
    lines jsonb DEFAULT '[]'::jsonb NOT NULL,
    invoice_source text,
    invoice_id uuid,
    invoice_number text,
    invoice_mode text,
    ignored boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT shop_orders_invoice_mode_check CHECK ((invoice_mode = ANY (ARRAY['matched'::text, 'issued'::text, 'manual'::text]))),
    CONSTRAINT shop_orders_invoice_source_check CHECK ((invoice_source = ANY (ARRAY['app'::text, 'ksef'::text])))
);


--
-- Name: shop_settlement_ops; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shop_settlement_ops (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    connection_id uuid,
    provider text NOT NULL,
    dedupe_key text NOT NULL,
    kind text NOT NULL,
    op_type text,
    occurred_at timestamp with time zone NOT NULL,
    op_date date NOT NULL,
    amount numeric(15,2) NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    fee numeric(15,2),
    external_id text,
    payment_id text,
    order_external_id text,
    payout_id text,
    wallet text,
    participant text,
    description text,
    order_id uuid,
    invoice_source text,
    invoice_id uuid,
    invoice_number text,
    sales_payment_id uuid,
    payout_op_id uuid,
    bank_transaction_id uuid,
    status text DEFAULT 'new'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT shop_settlement_ops_invoice_source_check CHECK ((invoice_source = ANY (ARRAY['app'::text, 'ksef'::text, 'archive'::text]))),
    CONSTRAINT shop_settlement_ops_kind_check CHECK ((kind = ANY (ARRAY['payment'::text, 'refund'::text, 'fee'::text, 'payout'::text, 'other'::text]))),
    CONSTRAINT shop_settlement_ops_status_check CHECK ((status = ANY (ARRAY['new'::text, 'matched'::text, 'ignored'::text])))
);


--
-- Name: site_protocols; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_protocols (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    writer_id uuid,
    created_by text,
    number text NOT NULL,
    number_seq integer NOT NULL,
    number_year integer NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    protocol_date date DEFAULT CURRENT_DATE NOT NULL,
    site text,
    contract_number text,
    period_from date,
    period_to date,
    client_name text,
    client_nip text,
    client_address text,
    client_representative text,
    contractor_name text,
    contractor_nip text,
    contractor_representative text,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    net_total numeric(14,2) DEFAULT 0 NOT NULL,
    notes text,
    signed_file jsonb,
    reject_reason text,
    submitted_at timestamp with time zone,
    approved_at timestamp with time zone,
    approved_by text,
    invoice_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    project_id uuid,
    CONSTRAINT site_protocols_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'approved'::text, 'rejected'::text])))
);


--
-- Name: site_work_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_work_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    worker_id uuid NOT NULL,
    project_id uuid,
    work_date date DEFAULT CURRENT_DATE NOT NULL,
    kind text NOT NULL,
    hours numeric(5,2),
    description text,
    files jsonb DEFAULT '[]'::jsonb NOT NULL,
    amount numeric(12,2),
    counterparty text,
    status text DEFAULT 'new'::text NOT NULL,
    cost_amount numeric(12,2),
    document_id uuid,
    moved_at timestamp with time zone,
    moved_by text,
    whatsapp_message_id uuid,
    raw_text text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT site_work_entries_hours_check CHECK (((hours IS NULL) OR ((hours > (0)::numeric) AND (hours <= (24)::numeric)))),
    CONSTRAINT site_work_entries_kind_check CHECK ((kind = ANY (ARRAY['hours'::text, 'receipt'::text, 'problem'::text, 'progress'::text, 'note'::text]))),
    CONSTRAINT site_work_entries_status_check CHECK ((status = ANY (ARRAY['new'::text, 'approved'::text, 'in_costs'::text, 'rejected'::text, 'resolved'::text])))
);


--
-- Name: site_worker_assignments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_worker_assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    worker_id uuid NOT NULL,
    project_id uuid NOT NULL,
    date_from date DEFAULT CURRENT_DATE NOT NULL,
    date_to date,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: site_workers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_workers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    phone text NOT NULL,
    kind text DEFAULT 'employee'::text NOT NULL,
    hourly_rate numeric(10,2),
    employee_id uuid,
    note text,
    active boolean DEFAULT true NOT NULL,
    welcomed_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT site_workers_hourly_rate_check CHECK (((hourly_rate IS NULL) OR (hourly_rate >= (0)::numeric))),
    CONSTRAINT site_workers_kind_check CHECK ((kind = ANY (ARRAY['employee'::text, 'external'::text, 'subcontractor'::text]))),
    CONSTRAINT site_workers_name_check CHECK ((length(btrim(name)) > 0)),
    CONSTRAINT site_workers_phone_check CHECK ((phone ~ '^\+[0-9]{8,15}$'::text))
);


--
-- Name: supplier_prepaid_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.supplier_prepaid_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    seller_nip text,
    seller_name text NOT NULL,
    counterparty_account text,
    title_hint text,
    auto_settle boolean DEFAULT true NOT NULL,
    active boolean DEFAULT true NOT NULL,
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    start_date date
);


--
-- Name: system_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_settings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    key text NOT NULL,
    value text,
    description text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);


--
-- Name: tax_advisors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tax_advisors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text,
    name text NOT NULL,
    email text NOT NULL,
    city text,
    online boolean DEFAULT true NOT NULL,
    bio text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: tax_obligation_payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tax_obligation_payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    obligation_id uuid NOT NULL,
    bank_transaction_id uuid NOT NULL,
    amount numeric(15,2) NOT NULL,
    payment_date date DEFAULT CURRENT_DATE NOT NULL,
    source text DEFAULT 'auto'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tax_obligation_payments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT tax_obligation_payments_source_check CHECK ((source = ANY (ARRAY['auto'::text, 'manual'::text])))
);


--
-- Name: tax_obligation_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tax_obligation_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    tax_type text NOT NULL,
    cycle text DEFAULT 'monthly'::text NOT NULL,
    due_day integer DEFAULT 20 NOT NULL,
    account_number text,
    default_amount numeric(15,2),
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tax_obligation_templates_cycle_check CHECK ((cycle = ANY (ARRAY['monthly'::text, 'quarterly'::text]))),
    CONSTRAINT tax_obligation_templates_default_amount_check CHECK (((default_amount IS NULL) OR (default_amount >= (0)::numeric))),
    CONSTRAINT tax_obligation_templates_due_day_check CHECK (((due_day >= 1) AND (due_day <= 31)))
);


--
-- Name: tax_obligations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tax_obligations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    month text NOT NULL,
    tax_type text NOT NULL,
    amount numeric(12,2) DEFAULT 0 NOT NULL,
    due_date date NOT NULL,
    status text DEFAULT 'pending'::text,
    paid_amount numeric(12,2) DEFAULT 0,
    paid_at timestamp with time zone,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    created_by_user_id text,
    approved boolean DEFAULT false NOT NULL,
    approved_by text,
    approved_at timestamp with time zone,
    sent_at timestamp with time zone,
    sent_by text,
    account_number text,
    reminder_sent_at timestamp with time zone,
    client_paid_at timestamp with time zone,
    client_paid_by text,
    CONSTRAINT tax_obligations_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'overdue'::text, 'partially_paid'::text]))),
    CONSTRAINT tax_obligations_tax_type_check CHECK ((tax_type = ANY (ARRAY['VAT'::text, 'PIT'::text, 'PIT4'::text, 'CIT'::text, 'ZUS'::text, 'ZUS_SPOLKA'::text, 'PPK'::text, 'FEE'::text, 'OTHER'::text])))
);


--
-- Name: tax_obligations_summary; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tax_obligations_summary (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    month text NOT NULL,
    tax_type text NOT NULL,
    total_amount numeric(12,2) DEFAULT 0 NOT NULL,
    total_paid numeric(12,2) DEFAULT 0 NOT NULL,
    companies_count integer DEFAULT 0,
    companies_paid_count integer DEFAULT 0,
    generated_at timestamp with time zone DEFAULT now()
);


--
-- Name: tax_returns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tax_returns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text,
    year integer NOT NULL,
    form text NOT NULL,
    taxpayer_name text,
    input jsonb DEFAULT '{}'::jsonb NOT NULL,
    result jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    upo_number text,
    sent_at timestamp with time zone,
    notes text,
    created_by text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id text,
    CONSTRAINT tax_returns_form_check CHECK ((form = ANY (ARRAY['PIT-36'::text, 'PIT-36L'::text, 'PIT-28'::text, 'PIT-37'::text, 'PIT-38'::text]))),
    CONSTRAINT tax_returns_owner_chk CHECK (((company_id IS NOT NULL) OR (user_id IS NOT NULL))),
    CONSTRAINT tax_returns_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'ready'::text, 'sent'::text, 'accepted'::text]))),
    CONSTRAINT tax_returns_year_check CHECK (((year >= 2020) AND (year <= 2100)))
);


--
-- Name: timesheets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.timesheets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    employee_id uuid NOT NULL,
    work_date date NOT NULL,
    hours_worked numeric(5,2) DEFAULT 0 NOT NULL,
    break_minutes integer DEFAULT 0 NOT NULL,
    work_type text DEFAULT 'normal'::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    notes text,
    approved_by text,
    approved_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT timesheets_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT timesheets_work_type_check CHECK ((work_type = ANY (ARRAY['normal'::text, 'overtime'::text, 'night'::text, 'weekend'::text, 'holiday'::text])))
);


--
-- Name: tire_appointments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_appointments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    customer_id uuid,
    set_id uuid,
    plate text,
    contact_name text,
    contact_phone text,
    starts_at timestamp with time zone NOT NULL,
    duration_min integer DEFAULT 30 NOT NULL,
    kind text DEFAULT 'swap'::text NOT NULL,
    status text DEFAULT 'confirmed'::text NOT NULL,
    source text DEFAULT 'app'::text NOT NULL,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tire_appointments_duration_min_check CHECK (((duration_min >= 5) AND (duration_min <= 480))),
    CONSTRAINT tire_appointments_kind_check CHECK ((kind = ANY (ARRAY['swap'::text, 'storage'::text, 'release'::text, 'other'::text]))),
    CONSTRAINT tire_appointments_source_check CHECK ((source = ANY (ARRAY['app'::text, 'client'::text]))),
    CONSTRAINT tire_appointments_status_check CHECK ((status = ANY (ARRAY['requested'::text, 'confirmed'::text, 'done'::text, 'cancelled'::text])))
);


--
-- Name: tire_charges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_charges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    customer_id uuid NOT NULL,
    set_id uuid,
    stay_id uuid,
    kind text DEFAULT 'storage'::text NOT NULL,
    description text NOT NULL,
    amount numeric(12,2) NOT NULL,
    vat_rate text DEFAULT '20'::text NOT NULL,
    due_date date,
    status text DEFAULT 'unpaid'::text NOT NULL,
    paid_at timestamp with time zone,
    payment_method text,
    invoice_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tire_charges_amount_check CHECK ((amount >= (0)::numeric)),
    CONSTRAINT tire_charges_kind_check CHECK ((kind = ANY (ARRAY['storage'::text, 'service'::text, 'other'::text]))),
    CONSTRAINT tire_charges_status_check CHECK ((status = ANY (ARRAY['unpaid'::text, 'paid'::text, 'cancelled'::text])))
);


--
-- Name: tire_customers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_customers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    kind text DEFAULT 'person'::text NOT NULL,
    name text NOT NULL,
    tax_id text,
    phone text,
    email text,
    address text,
    postal_code text,
    city text,
    contractor_id uuid,
    price_season numeric(12,2),
    preferred_channel text DEFAULT 'sms'::text NOT NULL,
    consent_reminders boolean DEFAULT true NOT NULL,
    booking_token text DEFAULT replace((gen_random_uuid())::text, '-'::text, ''::text) NOT NULL,
    notes text,
    archived boolean DEFAULT false NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tire_customers_kind_check CHECK ((kind = ANY (ARRAY['person'::text, 'company'::text]))),
    CONSTRAINT tire_customers_preferred_channel_check CHECK ((preferred_channel = ANY (ARRAY['sms'::text, 'email'::text, 'whatsapp'::text])))
);


--
-- Name: tire_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    set_id uuid,
    customer_id uuid,
    kind text NOT NULL,
    label text NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    user_id text,
    user_name text,
    at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: tire_intake_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_intake_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    source text DEFAULT 'whatsapp'::text NOT NULL,
    phone text,
    user_id text,
    user_name text,
    customer_id uuid,
    plate text,
    caption text,
    reading jsonb DEFAULT '{}'::jsonb NOT NULL,
    photos jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    set_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tire_intake_drafts_source_check CHECK ((source = ANY (ARRAY['whatsapp'::text, 'app'::text]))),
    CONSTRAINT tire_intake_drafts_status_check CHECK ((status = ANY (ARRAY['open'::text, 'used'::text, 'dismissed'::text])))
);


--
-- Name: tire_locations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_locations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    sector text NOT NULL,
    rack text DEFAULT ''::text NOT NULL,
    shelf text DEFAULT ''::text NOT NULL,
    capacity integer DEFAULT 1 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tire_locations_capacity_check CHECK (((capacity >= 1) AND (capacity <= 100)))
);


--
-- Name: tire_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    customer_id uuid,
    set_id uuid,
    kind text NOT NULL,
    channel text NOT NULL,
    dedupe_key text,
    to_address text,
    body text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    error text,
    sent_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tire_messages_channel_check CHECK ((channel = ANY (ARRAY['email'::text, 'sms'::text, 'whatsapp'::text]))),
    CONSTRAINT tire_messages_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text, 'skipped'::text])))
);


--
-- Name: tire_set_photos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_set_photos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    set_id uuid NOT NULL,
    storage_path text NOT NULL,
    mime_type text DEFAULT 'image/jpeg'::text NOT NULL,
    bytes integer DEFAULT 0 NOT NULL,
    caption text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: tire_sets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_sets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    number text NOT NULL,
    customer_id uuid NOT NULL,
    vehicle_id uuid,
    season text DEFAULT 'winter'::text NOT NULL,
    with_rims boolean DEFAULT false NOT NULL,
    quantity integer DEFAULT 4 NOT NULL,
    brand text,
    model text,
    size text,
    dot text,
    tread_mm jsonb DEFAULT '[]'::jsonb NOT NULL,
    condition text DEFAULT 'good'::text NOT NULL,
    damages text,
    rims text DEFAULT 'none'::text NOT NULL,
    rims_info text,
    tpms boolean DEFAULT false NOT NULL,
    tpms_info text,
    status text DEFAULT 'stored'::text NOT NULL,
    location_id uuid,
    stored_at timestamp with time zone,
    storage_until date,
    price_season numeric(12,2),
    needs_replacement boolean DEFAULT false NOT NULL,
    replacement_notified_at timestamp with time zone,
    end_notified_for date,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tire_sets_condition_check CHECK ((condition = ANY (ARRAY['new'::text, 'good'::text, 'fair'::text, 'worn'::text, 'damaged'::text]))),
    CONSTRAINT tire_sets_quantity_check CHECK (((quantity >= 1) AND (quantity <= 12))),
    CONSTRAINT tire_sets_rims_check CHECK ((rims = ANY (ARRAY['none'::text, 'steel'::text, 'alloy'::text]))),
    CONSTRAINT tire_sets_season_check CHECK ((season = ANY (ARRAY['summer'::text, 'winter'::text, 'all_season'::text]))),
    CONSTRAINT tire_sets_status_check CHECK ((status = ANY (ARRAY['stored'::text, 'released'::text, 'disposed'::text])))
);


--
-- Name: tire_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_settings (
    company_id text NOT NULL,
    price_season numeric(12,2) DEFAULT 0 NOT NULL,
    vat_rate text DEFAULT '20'::text NOT NULL,
    storage_months integer DEFAULT 6 NOT NULL,
    spring_reminder text DEFAULT '03-15'::text NOT NULL,
    autumn_reminder text DEFAULT '10-15'::text NOT NULL,
    min_tread_summer numeric(4,1) DEFAULT 3.0 NOT NULL,
    min_tread_winter numeric(4,1) DEFAULT 4.0 NOT NULL,
    storage_end_days integer DEFAULT 14 NOT NULL,
    booking_enabled boolean DEFAULT true NOT NULL,
    booking_hours jsonb DEFAULT '{"to": "17:00", "days": [1, 2, 3, 4, 5], "from": "08:00", "slot": 30}'::jsonb NOT NULL,
    auto_email boolean DEFAULT true NOT NULL,
    auto_sms boolean DEFAULT false NOT NULL,
    number_prefix text DEFAULT 'КШ'::text NOT NULL,
    next_number integer DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tire_settings_storage_months_check CHECK (((storage_months >= 1) AND (storage_months <= 24)))
);


--
-- Name: tire_stays; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_stays (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    set_id uuid NOT NULL,
    season_label text,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    received_by text,
    received_by_name text,
    released_at timestamp with time zone,
    released_by text,
    released_by_name text,
    location_id uuid,
    tread_in jsonb DEFAULT '[]'::jsonb NOT NULL,
    tread_out jsonb,
    condition_in text,
    condition_out text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: tire_vehicles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tire_vehicles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    customer_id uuid NOT NULL,
    plate text NOT NULL,
    make text,
    model text,
    vin text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ui_translations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ui_translations (
    lang text NOT NULL,
    source text NOT NULL,
    text text NOT NULL,
    origin text DEFAULT 'ai'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ui_translations_lang_check CHECK ((lang = ANY (ARRAY['en'::text, 'de'::text, 'ru'::text, 'uk'::text]))),
    CONSTRAINT ui_translations_origin_check CHECK ((origin = ANY (ARRAY['ai'::text, 'manual'::text])))
);


--
-- Name: usage_pricing; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usage_pricing (
    company_id text NOT NULL,
    sales_invoice_price numeric(12,4) DEFAULT 0 NOT NULL,
    cost_invoice_price numeric(12,4) DEFAULT 0 NOT NULL,
    whatsapp_in_price numeric(12,4) DEFAULT 0 NOT NULL,
    whatsapp_out_price numeric(12,4) DEFAULT 0 NOT NULL,
    ai_1k_tokens_price numeric(12,4) DEFAULT 0 NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    ksef_invoice_price numeric(12,4) DEFAULT 0 NOT NULL,
    whatsapp_notification_price numeric(12,4) DEFAULT 0 NOT NULL,
    whatsapp_marketing_price numeric(12,4) DEFAULT 0 NOT NULL,
    storage_gb_price numeric(12,4) DEFAULT 0 NOT NULL,
    subscription_price numeric(12,4) DEFAULT 0 NOT NULL
);


--
-- Name: user_accountants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_accountants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    accountant_user_id text NOT NULL,
    is_primary boolean DEFAULT false,
    is_locked boolean DEFAULT false,
    referral_code_id uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: user_action_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_action_daily (
    id bigint NOT NULL,
    day date NOT NULL,
    user_id text NOT NULL,
    company_id text,
    path text NOT NULL,
    action text NOT NULL,
    clicks integer DEFAULT 0 NOT NULL,
    last_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_action_daily_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_action_daily_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_action_daily_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_action_daily_id_seq OWNED BY public.user_action_daily.id;


--
-- Name: user_activity_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_activity_daily (
    id bigint NOT NULL,
    day date NOT NULL,
    user_id text NOT NULL,
    company_id text,
    path text NOT NULL,
    tab text DEFAULT ''::text NOT NULL,
    visits integer DEFAULT 0 NOT NULL,
    seconds integer DEFAULT 0 NOT NULL,
    last_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_activity_daily_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_activity_daily_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_activity_daily_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_activity_daily_id_seq OWNED BY public.user_activity_daily.id;


--
-- Name: user_error_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_error_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id text,
    user_name text,
    company_id text,
    path text,
    source text DEFAULT 'toast'::text NOT NULL,
    message text NOT NULL,
    detail jsonb
);


--
-- Name: user_login_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_login_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    logged_in_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    logged_out_at timestamp with time zone,
    device text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_notices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_notices (
    user_id text NOT NULL,
    notice text NOT NULL,
    choice text,
    seen_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id text NOT NULL,
    email text NOT NULL,
    name text NOT NULL,
    phone text,
    avatar_url text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    referred_by_code text,
    role text DEFAULT 'company_owner'::text,
    password_hash text,
    theme_preference character varying(10) DEFAULT 'light'::character varying,
    last_login_at timestamp with time zone,
    role_before_superadmin text,
    is_demo boolean DEFAULT false NOT NULL,
    nav_shortcuts jsonb,
    sessions_valid_after timestamp with time zone,
    totp_secret_enc text,
    totp_pending_enc text,
    totp_enabled_at timestamp with time zone,
    totp_last_step bigint,
    totp_recovery_hashes text[],
    CONSTRAINT users_theme_preference_check CHECK (((theme_preference)::text = ANY (ARRAY[('light'::character varying)::text, ('dark'::character varying)::text, ('system'::character varying)::text])))
);


--
-- Name: value_survey_ai_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.value_survey_ai_groups (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    answers_count integer DEFAULT 0 NOT NULL,
    groups jsonb DEFAULT '[]'::jsonb NOT NULL,
    model text
);


--
-- Name: value_survey_ai_groups_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.value_survey_ai_groups_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: value_survey_ai_groups_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.value_survey_ai_groups_id_seq OWNED BY public.value_survey_ai_groups.id;


--
-- Name: vehicle_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    vehicle_id uuid,
    kind text DEFAULT 'fuel'::text NOT NULL,
    status text DEFAULT 'done'::text NOT NULL,
    event_date date DEFAULT CURRENT_DATE NOT NULL,
    odometer integer,
    liters numeric(10,2),
    amount numeric(12,2),
    currency text DEFAULT 'UAH'::text NOT NULL,
    full_tank boolean DEFAULT true NOT NULL,
    station text,
    seller_nip text,
    invoice_number text,
    notes text,
    odometer_photo_url text,
    receipt_url text,
    receipt_name text,
    document_id uuid,
    ksef_invoice_id uuid,
    source text DEFAULT 'manual'::text NOT NULL,
    whatsapp_phone text,
    ai_note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vehicle_events_kind_check CHECK ((kind = ANY (ARRAY['fuel'::text, 'oil'::text, 'inspection'::text, 'service'::text, 'tires'::text, 'other'::text]))),
    CONSTRAINT vehicle_events_liters_check CHECK (((liters IS NULL) OR (liters >= (0)::numeric))),
    CONSTRAINT vehicle_events_odometer_check CHECK (((odometer IS NULL) OR (odometer >= 0))),
    CONSTRAINT vehicle_events_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'upload'::text, 'whatsapp'::text]))),
    CONSTRAINT vehicle_events_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'done'::text])))
);


--
-- Name: vehicle_mileage_months; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_mileage_months (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    vehicle_id uuid NOT NULL,
    month text NOT NULL,
    odometer_start integer,
    odometer_end integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vehicle_mileage_months_month_check CHECK ((month ~ '^\d{4}-\d{2}$'::text)),
    CONSTRAINT vehicle_mileage_months_odometer_end_check CHECK (((odometer_end IS NULL) OR (odometer_end >= 0))),
    CONSTRAINT vehicle_mileage_months_odometer_start_check CHECK (((odometer_start IS NULL) OR (odometer_start >= 0)))
);


--
-- Name: vehicle_routes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_routes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    route_from text NOT NULL,
    route_to text NOT NULL,
    purpose text,
    distance_km numeric(8,1) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vehicle_routes_distance_km_check CHECK ((distance_km > (0)::numeric))
);


--
-- Name: vehicle_trips; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_trips (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    vehicle_id uuid NOT NULL,
    trip_date date DEFAULT CURRENT_DATE NOT NULL,
    route_from text NOT NULL,
    route_to text NOT NULL,
    purpose text NOT NULL,
    distance_km numeric(8,1) NOT NULL,
    driver_name text,
    odometer_start integer,
    odometer_end integer,
    rate_per_km numeric(6,4),
    source text DEFAULT 'manual'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vehicle_trips_distance_km_check CHECK ((distance_km > (0)::numeric)),
    CONSTRAINT vehicle_trips_odometer_end_check CHECK (((odometer_end IS NULL) OR (odometer_end >= 0))),
    CONSTRAINT vehicle_trips_odometer_start_check CHECK (((odometer_start IS NULL) OR (odometer_start >= 0))),
    CONSTRAINT vehicle_trips_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'whatsapp'::text])))
);


--
-- Name: vehicles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    registration text NOT NULL,
    make text,
    model text,
    production_year integer,
    vin text,
    fuel_type text DEFAULT 'diesel'::text NOT NULL,
    initial_odometer integer DEFAULT 0 NOT NULL,
    inspection_due_date date,
    oil_interval_km integer DEFAULT 15000 NOT NULL,
    oil_interval_months integer DEFAULT 12 NOT NULL,
    last_oil_change_km integer,
    last_oil_change_date date,
    driver_name text,
    notes text,
    reminders_enabled boolean DEFAULT true NOT NULL,
    inspection_reminder_month_sent_at timestamp with time zone,
    inspection_reminder_week_sent_at timestamp with time zone,
    oil_reminder_sent_at timestamp with time zone,
    archived_at timestamp with time zone,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    usage_kind text DEFAULT 'company'::text NOT NULL,
    rate_class text DEFAULT 'car_gt900'::text NOT NULL,
    rate_per_km numeric(6,4),
    vat26_date date,
    vat_class text DEFAULT 'passenger'::text NOT NULL,
    CONSTRAINT vehicles_fuel_type_check CHECK ((fuel_type = ANY (ARRAY['diesel'::text, 'petrol'::text, 'lpg'::text, 'hybrid'::text, 'electric'::text, 'other'::text]))),
    CONSTRAINT vehicles_initial_odometer_check CHECK ((initial_odometer >= 0)),
    CONSTRAINT vehicles_oil_interval_km_check CHECK ((oil_interval_km > 0)),
    CONSTRAINT vehicles_oil_interval_months_check CHECK ((oil_interval_months > 0)),
    CONSTRAINT vehicles_rate_class_check CHECK ((rate_class = ANY (ARRAY['car_le900'::text, 'car_gt900'::text, 'motorcycle'::text, 'moped'::text]))),
    CONSTRAINT vehicles_rate_per_km_check CHECK (((rate_per_km IS NULL) OR (rate_per_km >= (0)::numeric))),
    CONSTRAINT vehicles_registration_check CHECK ((length(btrim(registration)) > 0)),
    CONSTRAINT vehicles_usage_kind_check CHECK ((usage_kind = ANY (ARRAY['company'::text, 'private'::text]))),
    CONSTRAINT vehicles_vat_class_check CHECK ((vat_class = ANY (ARRAY['passenger'::text, 'truck'::text])))
);


--
-- Name: visitor_chat_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visitor_chat_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id text NOT NULL,
    ip_hash text NOT NULL,
    page text,
    question text NOT NULL,
    question_norm text DEFAULT ''::text NOT NULL,
    answer text,
    sources text[] DEFAULT '{}'::text[] NOT NULL,
    answered boolean DEFAULT false NOT NULL,
    error text,
    model text,
    input_tokens integer,
    output_tokens integer,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: visitor_leads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visitor_leads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id text,
    ip_hash text NOT NULL,
    name text,
    email text,
    phone text,
    message text,
    page text,
    after_hours boolean DEFAULT false NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    note text,
    notified boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT visitor_leads_check CHECK (((email IS NOT NULL) OR (phone IS NOT NULL))),
    CONSTRAINT visitor_leads_status_check CHECK ((status = ANY (ARRAY['new'::text, 'contacted'::text, 'closed'::text])))
);


--
-- Name: voice_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.voice_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text,
    user_id text,
    source text NOT NULL,
    phone text,
    whatsapp_message_id uuid,
    storage_path text,
    mime_type text DEFAULT 'audio/ogg'::text NOT NULL,
    bytes integer DEFAULT 0 NOT NULL,
    language text DEFAULT 'uk'::text NOT NULL,
    transcript text,
    status text DEFAULT 'transcribed'::text NOT NULL,
    intent text,
    findings jsonb DEFAULT '[]'::jsonb NOT NULL,
    candidate_company_ids text[],
    forwarded_at timestamp with time zone,
    forwarded_by text,
    forwarded_thread_id uuid,
    expires_at timestamp with time zone DEFAULT (now() + '90 days'::interval) NOT NULL,
    audio_deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT voice_messages_source_check CHECK ((source = ANY (ARRAY['whatsapp'::text, 'panel'::text]))),
    CONSTRAINT voice_messages_status_check CHECK ((status = ANY (ARRAY['transcribed'::text, 'failed'::text, 'awaiting_confirmation'::text, 'confirmed'::text, 'cancelled'::text])))
);


--
-- Name: warehouse_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouse_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    name text NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: warehouse_item_aliases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouse_item_aliases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    item_key text NOT NULL,
    item_id uuid NOT NULL,
    name text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: warehouse_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouse_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    item_key text NOT NULL,
    name text NOT NULL,
    unit text DEFAULT 'szt.'::text NOT NULL,
    category text,
    hidden boolean DEFAULT false NOT NULL,
    min_qty numeric(14,4),
    last_price numeric(14,4),
    last_purchase_at date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: warehouse_moves; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouse_moves (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    item_id uuid NOT NULL,
    kind text NOT NULL,
    qty numeric(14,4) NOT NULL,
    move_date date DEFAULT CURRENT_DATE NOT NULL,
    unit_price numeric(14,4),
    ksef_invoice_id uuid,
    line_no integer,
    invoice_number text,
    seller_name text,
    target text,
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    project_id uuid,
    auto boolean DEFAULT false NOT NULL,
    stocktake_id uuid,
    sale_ref text,
    shop_order_id uuid,
    loss_reason text,
    expiry_date date,
    CONSTRAINT warehouse_moves_kind_check CHECK ((kind = ANY (ARRAY['in'::text, 'out'::text, 'inventory'::text]))),
    CONSTRAINT warehouse_moves_loss_reason_check CHECK (((loss_reason IS NULL) OR ((kind = 'out'::text) AND (loss_reason = ANY (ARRAY['return_supplier'::text, 'damaged'::text, 'expired'::text, 'other'::text])))))
);


--
-- Name: warehouse_sale_scans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouse_sale_scans (
    company_id text NOT NULL,
    sale_ref text NOT NULL,
    invoice_number text,
    issue_date date,
    lines integer DEFAULT 0 NOT NULL,
    unmatched jsonb DEFAULT '[]'::jsonb NOT NULL,
    scanned_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: warehouse_scans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouse_scans (
    ksef_invoice_id uuid NOT NULL,
    company_id text NOT NULL,
    lines integer DEFAULT 0 NOT NULL,
    scanned_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: warehouse_stocktake_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouse_stocktake_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    stocktake_id uuid NOT NULL,
    item_id uuid NOT NULL,
    name text NOT NULL,
    unit text NOT NULL,
    category text,
    expected numeric(14,4) DEFAULT 0 NOT NULL,
    counted numeric(14,4),
    unit_price numeric(14,4)
);


--
-- Name: warehouse_stocktakes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouse_stocktakes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    stocktake_date date DEFAULT CURRENT_DATE NOT NULL,
    title text,
    status text DEFAULT 'open'::text NOT NULL,
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    CONSTRAINT warehouse_stocktakes_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text])))
);


--
-- Name: whatsapp_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.whatsapp_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    message_sid text,
    account_sid text,
    from_number text NOT NULL,
    to_number text NOT NULL,
    body text,
    media_url text,
    media_content_type text,
    num_media integer DEFAULT 0,
    direction text NOT NULL,
    status text DEFAULT 'received'::text,
    company_id text,
    company_name text,
    user_phone text,
    user_name text,
    processed boolean DEFAULT false,
    processed_at timestamp with time zone,
    document_type text,
    document_id uuid,
    raw_payload jsonb,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    original_twilio_media_url text,
    stored_file_url text,
    file_name text,
    conversation_id uuid,
    ai_analysis_status text,
    ai_document_class text,
    topic text,
    CONSTRAINT whatsapp_messages_ai_analysis_status_check CHECK ((ai_analysis_status = ANY (ARRAY['pending'::text, 'processing'::text, 'completed'::text, 'failed'::text]))),
    CONSTRAINT whatsapp_messages_direction_check CHECK ((direction = ANY (ARRAY['incoming'::text, 'outgoing'::text])))
);


--
-- Name: whatsapp_pending_invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.whatsapp_pending_invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    invoice_id uuid NOT NULL,
    user_id text NOT NULL,
    phone text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    result text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    kind text DEFAULT 'protocol'::text NOT NULL,
    CONSTRAINT whatsapp_pending_invoices_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'issued'::text, 'cancelled'::text, 'expired'::text])))
);


--
-- Name: work_protocols; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.work_protocols (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    offer_id uuid,
    number text NOT NULL,
    number_seq integer NOT NULL,
    number_year integer NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    work_date date DEFAULT CURRENT_DATE NOT NULL,
    buyer_name text,
    buyer_phone text,
    buyer_email text,
    vehicle jsonb,
    works jsonb DEFAULT '[]'::jsonb NOT NULL,
    photos jsonb DEFAULT '[]'::jsonb NOT NULL,
    notes text,
    handed_over_to text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: zus_balances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.zus_balances (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    as_of date NOT NULL,
    arrears numeric(14,2) DEFAULT 0 NOT NULL,
    overpayment numeric(14,2) DEFAULT 0 NOT NULL,
    source text DEFAULT 'manual'::text NOT NULL,
    file_name text,
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT zus_balances_arrears_check CHECK ((arrears >= (0)::numeric)),
    CONSTRAINT zus_balances_overpayment_check CHECK ((overpayment >= (0)::numeric)),
    CONSTRAINT zus_balances_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'file'::text])))
);


--
-- Name: zus_client_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.zus_client_settings (
    company_id text NOT NULL,
    pel_status text,
    pel_person text,
    pel_date date,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    owner_pesel text,
    title_code text,
    accident_rate numeric(4,2),
    nfz_code text,
    pays_benefits boolean DEFAULT false NOT NULL,
    CONSTRAINT zus_client_settings_accident_rate_check CHECK (((accident_rate IS NULL) OR ((accident_rate > (0)::numeric) AND (accident_rate < (10)::numeric)))),
    CONSTRAINT zus_client_settings_nfz_code_check CHECK (((nfz_code IS NULL) OR (nfz_code ~ '^(0[1-9]|1[0-6])R$'::text))),
    CONSTRAINT zus_client_settings_owner_pesel_check CHECK (((owner_pesel IS NULL) OR (owner_pesel ~ '^\d{11}$'::text))),
    CONSTRAINT zus_client_settings_pel_status_check CHECK (((pel_status IS NULL) OR (pel_status = ANY (ARRAY['yes'::text, 'no'::text, 'pending'::text])))),
    CONSTRAINT zus_client_settings_title_code_check CHECK (((title_code IS NULL) OR (title_code = ANY (ARRAY['0510'::text, '0570'::text, '0590'::text, '0540'::text]))))
);


--
-- Name: zus_declarations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.zus_declarations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    payroll_list_id uuid,
    declaration_type text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    period_year integer NOT NULL,
    period_month integer NOT NULL,
    total_employees integer DEFAULT 0 NOT NULL,
    total_contributions numeric(14,2) DEFAULT 0 NOT NULL,
    document_url text,
    notes text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT zus_declarations_declaration_type_check CHECK ((declaration_type = ANY (ARRAY['rca'::text, 'rza'::text, 'rsa'::text, 'dra'::text]))),
    CONSTRAINT zus_declarations_period_month_check CHECK (((period_month >= 1) AND (period_month <= 12)))
);


--
-- Name: zus_months; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.zus_months (
    company_id text NOT NULL,
    month text NOT NULL,
    declared_at timestamp with time zone,
    declared_by text,
    kedu_generated_at timestamp with time zone,
    CONSTRAINT zus_months_month_check CHECK ((month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text))
);


--
-- Name: zus_registrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.zus_registrations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id text NOT NULL,
    person_key text NOT NULL,
    kind text NOT NULL,
    event_date date NOT NULL,
    generated_at timestamp with time zone DEFAULT now() NOT NULL,
    generated_by uuid,
    CONSTRAINT zus_registrations_kind_check CHECK ((kind = ANY (ARRAY['zua'::text, 'zwua'::text, 'zza'::text])))
);


--
-- Name: api_rate_hits id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_rate_hits ALTER COLUMN id SET DEFAULT nextval('public.api_rate_hits_id_seq'::regclass);


--
-- Name: auth_login_failures id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_login_failures ALTER COLUMN id SET DEFAULT nextval('public.auth_login_failures_id_seq'::regclass);


--
-- Name: company_activity_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_activity_log ALTER COLUMN id SET DEFAULT nextval('public.company_activity_log_id_seq'::regclass);


--
-- Name: miska_learning_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_learning_events ALTER COLUMN id SET DEFAULT nextval('public.miska_learning_events_id_seq'::regclass);


--
-- Name: onboarding_need_groups id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_need_groups ALTER COLUMN id SET DEFAULT nextval('public.onboarding_need_groups_id_seq'::regclass);


--
-- Name: push_subscriptions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions ALTER COLUMN id SET DEFAULT nextval('public.push_subscriptions_id_seq'::regclass);


--
-- Name: user_action_daily id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_action_daily ALTER COLUMN id SET DEFAULT nextval('public.user_action_daily_id_seq'::regclass);


--
-- Name: user_activity_daily id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_activity_daily ALTER COLUMN id SET DEFAULT nextval('public.user_activity_daily_id_seq'::regclass);


--
-- Name: value_survey_ai_groups id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.value_survey_ai_groups ALTER COLUMN id SET DEFAULT nextval('public.value_survey_ai_groups_id_seq'::regclass);


--
-- Name: _tmp_ddl _tmp_ddl_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public._tmp_ddl
    ADD CONSTRAINT _tmp_ddl_pkey PRIMARY KEY (id);


--
-- Name: absences absences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.absences
    ADD CONSTRAINT absences_pkey PRIMARY KEY (id);


--
-- Name: accountant_referral_codes accountant_referral_codes_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accountant_referral_codes
    ADD CONSTRAINT accountant_referral_codes_code_key UNIQUE (code);


--
-- Name: accountant_referral_codes accountant_referral_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accountant_referral_codes
    ADD CONSTRAINT accountant_referral_codes_pkey PRIMARY KEY (id);


--
-- Name: accounting_notes accounting_notes_company_id_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_notes
    ADD CONSTRAINT accounting_notes_company_id_number_key UNIQUE (company_id, number);


--
-- Name: accounting_notes accounting_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_notes
    ADD CONSTRAINT accounting_notes_pkey PRIMARY KEY (id);


--
-- Name: accounting_profiles accounting_profiles_company_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_profiles
    ADD CONSTRAINT accounting_profiles_company_id_key UNIQUE (company_id);


--
-- Name: accounting_profiles accounting_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_profiles
    ADD CONSTRAINT accounting_profiles_pkey PRIMARY KEY (id);


--
-- Name: activity_tab_catalog activity_tab_catalog_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.activity_tab_catalog
    ADD CONSTRAINT activity_tab_catalog_pkey PRIMARY KEY (path, tab);


--
-- Name: ai_answer_reviews ai_answer_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_answer_reviews
    ADD CONSTRAINT ai_answer_reviews_pkey PRIMARY KEY (id);


--
-- Name: ai_assistant_answers ai_assistant_answers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_assistant_answers
    ADD CONSTRAINT ai_assistant_answers_pkey PRIMARY KEY (id);


--
-- Name: ai_assistant_usage ai_assistant_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_assistant_usage
    ADD CONSTRAINT ai_assistant_usage_pkey PRIMARY KEY (id);


--
-- Name: ai_document_analysis ai_document_analysis_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_document_analysis
    ADD CONSTRAINT ai_document_analysis_pkey PRIMARY KEY (id);


--
-- Name: ai_intent_patterns ai_intent_patterns_intent_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_intent_patterns
    ADD CONSTRAINT ai_intent_patterns_intent_key_key UNIQUE (intent_key);


--
-- Name: ai_intent_patterns ai_intent_patterns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_intent_patterns
    ADD CONSTRAINT ai_intent_patterns_pkey PRIMARY KEY (id);


--
-- Name: ai_interactions ai_interactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_interactions
    ADD CONSTRAINT ai_interactions_pkey PRIMARY KEY (id);


--
-- Name: ai_phrase_stats ai_phrase_stats_normalized_phrase_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_phrase_stats
    ADD CONSTRAINT ai_phrase_stats_normalized_phrase_key UNIQUE (normalized_phrase);


--
-- Name: ai_phrase_stats ai_phrase_stats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_phrase_stats
    ADD CONSTRAINT ai_phrase_stats_pkey PRIMARY KEY (id);


--
-- Name: ai_settings ai_settings_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_settings
    ADD CONSTRAINT ai_settings_key_key UNIQUE (key);


--
-- Name: ai_settings ai_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_settings
    ADD CONSTRAINT ai_settings_pkey PRIMARY KEY (id);


--
-- Name: ai_suggestions ai_suggestions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_suggestions
    ADD CONSTRAINT ai_suggestions_pkey PRIMARY KEY (id);


--
-- Name: ai_token_usage ai_token_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_token_usage
    ADD CONSTRAINT ai_token_usage_pkey PRIMARY KEY (id);


--
-- Name: aml_client_cards aml_client_cards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_client_cards
    ADD CONSTRAINT aml_client_cards_pkey PRIMARY KEY (company_id);


--
-- Name: aml_events aml_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_events
    ADD CONSTRAINT aml_events_pkey PRIMARY KEY (id);


--
-- Name: aml_office_settings aml_office_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_office_settings
    ADD CONSTRAINT aml_office_settings_pkey PRIMARY KEY (office_key);


--
-- Name: aml_persons aml_persons_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_persons
    ADD CONSTRAINT aml_persons_pkey PRIMARY KEY (id);


--
-- Name: aml_reports aml_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_reports
    ADD CONSTRAINT aml_reports_pkey PRIMARY KEY (id);


--
-- Name: aml_trainings aml_trainings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_trainings
    ADD CONSTRAINT aml_trainings_pkey PRIMARY KEY (id);


--
-- Name: aml_tx_reviews aml_tx_reviews_company_id_item_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_tx_reviews
    ADD CONSTRAINT aml_tx_reviews_company_id_item_key_key UNIQUE (company_id, item_key);


--
-- Name: aml_tx_reviews aml_tx_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_tx_reviews
    ADD CONSTRAINT aml_tx_reviews_pkey PRIMARY KEY (id);


--
-- Name: api_rate_hits api_rate_hits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_rate_hits
    ADD CONSTRAINT api_rate_hits_pkey PRIMARY KEY (id);


--
-- Name: approval_events approval_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_events
    ADD CONSTRAINT approval_events_pkey PRIMARY KEY (id);


--
-- Name: approval_paths approval_paths_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_paths
    ADD CONSTRAINT approval_paths_pkey PRIMARY KEY (id);


--
-- Name: archived_invoices archived_invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.archived_invoices
    ADD CONSTRAINT archived_invoices_pkey PRIMARY KEY (id);


--
-- Name: attendance_months attendance_months_company_id_period_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_months
    ADD CONSTRAINT attendance_months_company_id_period_key UNIQUE (company_id, period);


--
-- Name: attendance_months attendance_months_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_months
    ADD CONSTRAINT attendance_months_pkey PRIMARY KEY (id);


--
-- Name: attendance_worker_documents attendance_worker_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_worker_documents
    ADD CONSTRAINT attendance_worker_documents_pkey PRIMARY KEY (id);


--
-- Name: attendance_workers attendance_workers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_workers
    ADD CONSTRAINT attendance_workers_pkey PRIMARY KEY (id);


--
-- Name: auth_email_codes auth_email_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_email_codes
    ADD CONSTRAINT auth_email_codes_pkey PRIMARY KEY (id);


--
-- Name: auth_login_failures auth_login_failures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_login_failures
    ADD CONSTRAINT auth_login_failures_pkey PRIMARY KEY (id);


--
-- Name: authority_inspections authority_inspections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.authority_inspections
    ADD CONSTRAINT authority_inspections_pkey PRIMARY KEY (id);


--
-- Name: bank_imports bank_imports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_imports
    ADD CONSTRAINT bank_imports_pkey PRIMARY KEY (id);


--
-- Name: bank_transactions bank_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_transactions
    ADD CONSTRAINT bank_transactions_pkey PRIMARY KEY (id);


--
-- Name: booking_appointments booking_appointments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_appointments
    ADD CONSTRAINT booking_appointments_pkey PRIMARY KEY (id);


--
-- Name: booking_appointments booking_appointments_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_appointments
    ADD CONSTRAINT booking_appointments_token_key UNIQUE (token);


--
-- Name: booking_messages booking_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_messages
    ADD CONSTRAINT booking_messages_pkey PRIMARY KEY (id);


--
-- Name: booking_appointments booking_no_double_company; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_appointments
    ADD CONSTRAINT booking_no_double_company EXCLUDE USING gist (company_id WITH =, tstzrange(starts_at, block_until, '[)'::text) WITH &&) WHERE (((status = 'confirmed'::text) AND (resource_id IS NULL)));


--
-- Name: booking_appointments booking_no_double_resource; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_appointments
    ADD CONSTRAINT booking_no_double_resource EXCLUDE USING gist (resource_id WITH =, tstzrange(starts_at, block_until, '[)'::text) WITH &&) WHERE (((status = 'confirmed'::text) AND (resource_id IS NOT NULL)));


--
-- Name: booking_offers booking_offers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_offers
    ADD CONSTRAINT booking_offers_pkey PRIMARY KEY (id);


--
-- Name: booking_offers booking_offers_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_offers
    ADD CONSTRAINT booking_offers_token_key UNIQUE (token);


--
-- Name: booking_resources booking_resources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_resources
    ADD CONSTRAINT booking_resources_pkey PRIMARY KEY (id);


--
-- Name: booking_services booking_services_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_services
    ADD CONSTRAINT booking_services_pkey PRIMARY KEY (id);


--
-- Name: booking_settings booking_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_settings
    ADD CONSTRAINT booking_settings_pkey PRIMARY KEY (company_id);


--
-- Name: booking_waitlist booking_waitlist_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_waitlist
    ADD CONSTRAINT booking_waitlist_pkey PRIMARY KEY (id);


--
-- Name: business_trip_items business_trip_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trip_items
    ADD CONSTRAINT business_trip_items_pkey PRIMARY KEY (id);


--
-- Name: business_trips business_trips_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trips
    ADD CONSTRAINT business_trips_pkey PRIMARY KEY (id);


--
-- Name: calendar_connections calendar_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_connections
    ADD CONSTRAINT calendar_connections_pkey PRIMARY KEY (id);


--
-- Name: calendar_imported_events calendar_imported_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_imported_events
    ADD CONSTRAINT calendar_imported_events_pkey PRIMARY KEY (id);


--
-- Name: calendar_task_done calendar_task_done_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_task_done
    ADD CONSTRAINT calendar_task_done_pkey PRIMARY KEY (user_id, key);


--
-- Name: cash_register_reports cash_register_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cash_register_reports
    ADD CONSTRAINT cash_register_reports_pkey PRIMARY KEY (id);


--
-- Name: checklist_items checklist_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checklist_items
    ADD CONSTRAINT checklist_items_pkey PRIMARY KEY (id);


--
-- Name: cit_adjustments cit_adjustments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cit_adjustments
    ADD CONSTRAINT cit_adjustments_pkey PRIMARY KEY (id);


--
-- Name: cit_settings cit_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cit_settings
    ADD CONSTRAINT cit_settings_pkey PRIMARY KEY (company_id, year);


--
-- Name: client_notifications client_notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_notifications
    ADD CONSTRAINT client_notifications_pkey PRIMARY KEY (id);


--
-- Name: comm_company_packages comm_company_packages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comm_company_packages
    ADD CONSTRAINT comm_company_packages_pkey PRIMARY KEY (id);


--
-- Name: comm_ledger comm_ledger_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comm_ledger
    ADD CONSTRAINT comm_ledger_pkey PRIMARY KEY (id);


--
-- Name: comm_packages comm_packages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comm_packages
    ADD CONSTRAINT comm_packages_pkey PRIMARY KEY (id);


--
-- Name: comm_plans comm_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comm_plans
    ADD CONSTRAINT comm_plans_pkey PRIMARY KEY (code);


--
-- Name: comm_rates comm_rates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comm_rates
    ADD CONSTRAINT comm_rates_pkey PRIMARY KEY (id);


--
-- Name: comm_topup_requests comm_topup_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comm_topup_requests
    ADD CONSTRAINT comm_topup_requests_pkey PRIMARY KEY (id);


--
-- Name: comm_wallets comm_wallets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comm_wallets
    ADD CONSTRAINT comm_wallets_pkey PRIMARY KEY (company_id);


--
-- Name: companies companies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_pkey PRIMARY KEY (id);


--
-- Name: company_access_events company_access_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_access_events
    ADD CONSTRAINT company_access_events_pkey PRIMARY KEY (id);


--
-- Name: company_activity_log company_activity_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_activity_log
    ADD CONSTRAINT company_activity_log_pkey PRIMARY KEY (id);


--
-- Name: company_admin_events company_admin_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_admin_events
    ADD CONSTRAINT company_admin_events_pkey PRIMARY KEY (id);


--
-- Name: company_bank_accounts company_bank_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_bank_accounts
    ADD CONSTRAINT company_bank_accounts_pkey PRIMARY KEY (id);


--
-- Name: company_cash_entries company_cash_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_cash_entries
    ADD CONSTRAINT company_cash_entries_pkey PRIMARY KEY (id);


--
-- Name: company_contracts company_contracts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_contracts
    ADD CONSTRAINT company_contracts_pkey PRIMARY KEY (id);


--
-- Name: company_custom_roles company_custom_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_custom_roles
    ADD CONSTRAINT company_custom_roles_pkey PRIMARY KEY (id);


--
-- Name: company_doc_folders company_doc_folders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_doc_folders
    ADD CONSTRAINT company_doc_folders_pkey PRIMARY KEY (id);


--
-- Name: company_file_transfer company_file_transfer_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_file_transfer
    ADD CONSTRAINT company_file_transfer_pkey PRIMARY KEY (company_id, month);


--
-- Name: company_financing_files company_financing_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_financing_files
    ADD CONSTRAINT company_financing_files_pkey PRIMARY KEY (id);


--
-- Name: company_financing company_financing_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_financing
    ADD CONSTRAINT company_financing_pkey PRIMARY KEY (id);


--
-- Name: company_grants company_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_grants
    ADD CONSTRAINT company_grants_pkey PRIMARY KEY (id);


--
-- Name: company_invitations company_invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_invitations
    ADD CONSTRAINT company_invitations_pkey PRIMARY KEY (id);


--
-- Name: company_invitations company_invitations_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_invitations
    ADD CONSTRAINT company_invitations_token_key UNIQUE (token);


--
-- Name: company_licenses company_licenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_licenses
    ADD CONSTRAINT company_licenses_pkey PRIMARY KEY (id);


--
-- Name: company_onboarding company_onboarding_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_onboarding
    ADD CONSTRAINT company_onboarding_pkey PRIMARY KEY (company_id);


--
-- Name: company_phones company_phones_company_id_phone_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_phones
    ADD CONSTRAINT company_phones_company_id_phone_number_key UNIQUE (company_id, phone_number);


--
-- Name: company_phones company_phones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_phones
    ADD CONSTRAINT company_phones_pkey PRIMARY KEY (id);


--
-- Name: company_stamp_uses company_stamp_uses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_stamp_uses
    ADD CONSTRAINT company_stamp_uses_pkey PRIMARY KEY (id);


--
-- Name: company_stamps company_stamps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_stamps
    ADD CONSTRAINT company_stamps_pkey PRIMARY KEY (id);


--
-- Name: company_users company_users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_users
    ADD CONSTRAINT company_users_pkey PRIMARY KEY (id);


--
-- Name: company_users company_users_user_company_role_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_users
    ADD CONSTRAINT company_users_user_company_role_unique UNIQUE (user_id, company_id, role);


--
-- Name: contractor_payment_terms contractor_payment_terms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contractor_payment_terms
    ADD CONSTRAINT contractor_payment_terms_pkey PRIMARY KEY (id);


--
-- Name: contractor_payment_terms contractor_payment_terms_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contractor_payment_terms
    ADD CONSTRAINT contractor_payment_terms_uq UNIQUE (company_id, contractor_key);


--
-- Name: conversations conversations_phone_company_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_phone_company_key UNIQUE NULLS NOT DISTINCT (contact_phone, company_id);


--
-- Name: conversations conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_pkey PRIMARY KEY (id);


--
-- Name: costing_kit_items costing_kit_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_kit_items
    ADD CONSTRAINT costing_kit_items_pkey PRIMARY KEY (id);


--
-- Name: costing_kits costing_kits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_kits
    ADD CONSTRAINT costing_kits_pkey PRIMARY KEY (id);


--
-- Name: costing_material_purchases costing_material_purchases_ksef_invoice_id_line_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_material_purchases
    ADD CONSTRAINT costing_material_purchases_ksef_invoice_id_line_no_key UNIQUE (ksef_invoice_id, line_no);


--
-- Name: costing_material_purchases costing_material_purchases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_material_purchases
    ADD CONSTRAINT costing_material_purchases_pkey PRIMARY KEY (id);


--
-- Name: costing_materials costing_materials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_materials
    ADD CONSTRAINT costing_materials_pkey PRIMARY KEY (id);


--
-- Name: costing_purchase_links costing_purchase_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_purchase_links
    ADD CONSTRAINT costing_purchase_links_pkey PRIMARY KEY (company_id, purchase_key);


--
-- Name: costing_purchase_scans costing_purchase_scans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_purchase_scans
    ADD CONSTRAINT costing_purchase_scans_pkey PRIMARY KEY (ksef_invoice_id);


--
-- Name: customer_comm_channels customer_comm_channels_company_id_channel_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_comm_channels
    ADD CONSTRAINT customer_comm_channels_company_id_channel_key UNIQUE (company_id, channel);


--
-- Name: customer_comm_channels customer_comm_channels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_comm_channels
    ADD CONSTRAINT customer_comm_channels_pkey PRIMARY KEY (id);


--
-- Name: customer_comm_settings customer_comm_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_comm_settings
    ADD CONSTRAINT customer_comm_settings_pkey PRIMARY KEY (company_id);


--
-- Name: customer_contacts customer_contacts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_contacts
    ADD CONSTRAINT customer_contacts_pkey PRIMARY KEY (company_id, contractor_key);


--
-- Name: customer_messages customer_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_messages
    ADD CONSTRAINT customer_messages_pkey PRIMARY KEY (id);


--
-- Name: customer_msg_templates customer_msg_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_msg_templates
    ADD CONSTRAINT customer_msg_templates_pkey PRIMARY KEY (company_id, event);


--
-- Name: customer_shared_files customer_shared_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_shared_files
    ADD CONSTRAINT customer_shared_files_pkey PRIMARY KEY (token);


--
-- Name: demo_leads demo_leads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.demo_leads
    ADD CONSTRAINT demo_leads_pkey PRIMARY KEY (id);


--
-- Name: document_handovers document_handovers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_handovers
    ADD CONSTRAINT document_handovers_pkey PRIMARY KEY (id);


--
-- Name: document_status_history document_status_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_status_history
    ADD CONSTRAINT document_status_history_pkey PRIMARY KEY (id);


--
-- Name: documents documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_pkey PRIMARY KEY (id);


--
-- Name: email_inbound_blocked email_inbound_blocked_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_inbound_blocked
    ADD CONSTRAINT email_inbound_blocked_pkey PRIMARY KEY (company_id, sender);


--
-- Name: email_inbound_log email_inbound_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_inbound_log
    ADD CONSTRAINT email_inbound_log_pkey PRIMARY KEY (id);


--
-- Name: email_inbound_log email_inbound_log_provider_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_inbound_log
    ADD CONSTRAINT email_inbound_log_provider_id_key UNIQUE (provider_id);


--
-- Name: email_signatures email_signatures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_signatures
    ADD CONSTRAINT email_signatures_pkey PRIMARY KEY (company_id, user_id);


--
-- Name: employees employees_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_pkey PRIMARY KEY (id);


--
-- Name: employment_contracts employment_contracts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_contracts
    ADD CONSTRAINT employment_contracts_pkey PRIMARY KEY (id);


--
-- Name: equipment_inspections equipment_inspections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipment_inspections
    ADD CONSTRAINT equipment_inspections_pkey PRIMARY KEY (id);


--
-- Name: expense_refund_payees expense_refund_payees_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_refund_payees
    ADD CONSTRAINT expense_refund_payees_pkey PRIMARY KEY (company_id, person_key);


--
-- Name: faq_patterns faq_patterns_intent_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.faq_patterns
    ADD CONSTRAINT faq_patterns_intent_key_key UNIQUE (intent_key);


--
-- Name: faq_patterns faq_patterns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.faq_patterns
    ADD CONSTRAINT faq_patterns_pkey PRIMARY KEY (id);


--
-- Name: fixed_asset_changes fixed_asset_changes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fixed_asset_changes
    ADD CONSTRAINT fixed_asset_changes_pkey PRIMARY KEY (id);


--
-- Name: fixed_asset_skips fixed_asset_skips_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fixed_asset_skips
    ADD CONSTRAINT fixed_asset_skips_pkey PRIMARY KEY (company_id, ksef_invoice_id, line_no);


--
-- Name: fixed_assets fixed_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fixed_assets
    ADD CONSTRAINT fixed_assets_pkey PRIMARY KEY (id);


--
-- Name: gl_accounts gl_accounts_company_id_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_accounts
    ADD CONSTRAINT gl_accounts_company_id_number_key UNIQUE (company_id, number);


--
-- Name: gl_accounts gl_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_accounts
    ADD CONSTRAINT gl_accounts_pkey PRIMARY KEY (id);


--
-- Name: gl_entries gl_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_entries
    ADD CONSTRAINT gl_entries_pkey PRIMARY KEY (id);


--
-- Name: gl_fiscal_years gl_fiscal_years_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_fiscal_years
    ADD CONSTRAINT gl_fiscal_years_pkey PRIMARY KEY (company_id, year);


--
-- Name: gl_jpk_settings gl_jpk_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_jpk_settings
    ADD CONSTRAINT gl_jpk_settings_pkey PRIMARY KEY (company_id);


--
-- Name: gl_lines gl_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_lines
    ADD CONSTRAINT gl_lines_pkey PRIMARY KEY (id);


--
-- Name: hr_alerts hr_alerts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_alerts
    ADD CONSTRAINT hr_alerts_pkey PRIMARY KEY (id);


--
-- Name: hr_contract_register hr_contract_register_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_contract_register
    ADD CONSTRAINT hr_contract_register_pkey PRIMARY KEY (id);


--
-- Name: hr_contract_sign_reminders hr_contract_sign_reminders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_contract_sign_reminders
    ADD CONSTRAINT hr_contract_sign_reminders_pkey PRIMARY KEY (id);


--
-- Name: hr_contract_templates hr_contract_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_contract_templates
    ADD CONSTRAINT hr_contract_templates_pkey PRIMARY KEY (id);


--
-- Name: hr_documents hr_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_documents
    ADD CONSTRAINT hr_documents_pkey PRIMARY KEY (id);


--
-- Name: hr_payroll_recon_imports hr_payroll_recon_imports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_payroll_recon_imports
    ADD CONSTRAINT hr_payroll_recon_imports_pkey PRIMARY KEY (id);


--
-- Name: hr_payroll_recon_marks hr_payroll_recon_marks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_payroll_recon_marks
    ADD CONSTRAINT hr_payroll_recon_marks_pkey PRIMARY KEY (id);


--
-- Name: hr_postings hr_postings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_postings
    ADD CONSTRAINT hr_postings_pkey PRIMARY KEY (id);


--
-- Name: hr_required_documents hr_required_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_required_documents
    ADD CONSTRAINT hr_required_documents_pkey PRIMARY KEY (id);


--
-- Name: hr_timesheet_events hr_timesheet_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_timesheet_events
    ADD CONSTRAINT hr_timesheet_events_pkey PRIMARY KEY (id);


--
-- Name: hr_timesheets hr_timesheets_group_id_period_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_timesheets
    ADD CONSTRAINT hr_timesheets_group_id_period_key UNIQUE (group_id, period);


--
-- Name: hr_timesheets hr_timesheets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_timesheets
    ADD CONSTRAINT hr_timesheets_pkey PRIMARY KEY (id);


--
-- Name: hr_work_groups hr_work_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_work_groups
    ADD CONSTRAINT hr_work_groups_pkey PRIMARY KEY (id);


--
-- Name: insurance_history_requests insurance_history_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_history_requests
    ADD CONSTRAINT insurance_history_requests_pkey PRIMARY KEY (id);


--
-- Name: insurance_history_requests insurance_history_requests_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_history_requests
    ADD CONSTRAINT insurance_history_requests_token_key UNIQUE (token);


--
-- Name: insurance_periods insurance_periods_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_periods
    ADD CONSTRAINT insurance_periods_pkey PRIMARY KEY (id);


--
-- Name: insurance_policies insurance_policies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_policies
    ADD CONSTRAINT insurance_policies_pkey PRIMARY KEY (id);


--
-- Name: integration_requests integration_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.integration_requests
    ADD CONSTRAINT integration_requests_pkey PRIMARY KEY (id);


--
-- Name: intent_patterns intent_patterns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intent_patterns
    ADD CONSTRAINT intent_patterns_pkey PRIMARY KEY (id);


--
-- Name: intent_responses intent_responses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intent_responses
    ADD CONSTRAINT intent_responses_pkey PRIMARY KEY (id);


--
-- Name: intent_usage_logs intent_usage_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intent_usage_logs
    ADD CONSTRAINT intent_usage_logs_pkey PRIMARY KEY (id);


--
-- Name: investor_flows investor_flows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investor_flows
    ADD CONSTRAINT investor_flows_pkey PRIMARY KEY (id);


--
-- Name: investor_stakes investor_stakes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investor_stakes
    ADD CONSTRAINT investor_stakes_pkey PRIMARY KEY (id);


--
-- Name: invoice_categories invoice_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_categories
    ADD CONSTRAINT invoice_categories_pkey PRIMARY KEY (id);


--
-- Name: invoice_contractors invoice_contractors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_contractors
    ADD CONSTRAINT invoice_contractors_pkey PRIMARY KEY (id);


--
-- Name: invoice_counters invoice_counters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_counters
    ADD CONSTRAINT invoice_counters_pkey PRIMARY KEY (company_id, series, period);


--
-- Name: invoice_deductions invoice_deductions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_deductions
    ADD CONSTRAINT invoice_deductions_pkey PRIMARY KEY (id);


--
-- Name: invoice_emails invoice_emails_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_emails
    ADD CONSTRAINT invoice_emails_pkey PRIMARY KEY (id);


--
-- Name: invoice_line_allocations invoice_line_allocations_invoice_id_line_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_line_allocations
    ADD CONSTRAINT invoice_line_allocations_invoice_id_line_no_key UNIQUE (invoice_id, line_no);


--
-- Name: invoice_line_allocations invoice_line_allocations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_line_allocations
    ADD CONSTRAINT invoice_line_allocations_pkey PRIMARY KEY (id);


--
-- Name: invoice_numbering_checks invoice_numbering_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_numbering_checks
    ADD CONSTRAINT invoice_numbering_checks_pkey PRIMARY KEY (id);


--
-- Name: invoice_numbering_dismissed invoice_numbering_dismissed_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_numbering_dismissed
    ADD CONSTRAINT invoice_numbering_dismissed_pkey PRIMARY KEY (company_id, item_key);


--
-- Name: invoice_print_logos invoice_print_logos_company_id_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_print_logos
    ADD CONSTRAINT invoice_print_logos_company_id_hash_key UNIQUE (company_id, hash);


--
-- Name: invoice_print_logos invoice_print_logos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_print_logos
    ADD CONSTRAINT invoice_print_logos_pkey PRIMARY KEY (id);


--
-- Name: invoice_products invoice_products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_products
    ADD CONSTRAINT invoice_products_pkey PRIMARY KEY (id);


--
-- Name: invoice_relations invoice_relations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_relations
    ADD CONSTRAINT invoice_relations_pkey PRIMARY KEY (id);


--
-- Name: invoice_relations invoice_relations_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_relations
    ADD CONSTRAINT invoice_relations_unique UNIQUE (invoice_id, related_invoice_id);


--
-- Name: invoice_scopes invoice_scopes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_scopes
    ADD CONSTRAINT invoice_scopes_pkey PRIMARY KEY (id);


--
-- Name: invoice_settings invoice_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_settings
    ADD CONSTRAINT invoice_settings_pkey PRIMARY KEY (company_id);


--
-- Name: invoice_stores invoice_stores_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_stores
    ADD CONSTRAINT invoice_stores_pkey PRIMARY KEY (id);


--
-- Name: job_valuations job_valuations_company_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_valuations
    ADD CONSTRAINT job_valuations_company_id_position_key UNIQUE (company_id, "position");


--
-- Name: job_valuations job_valuations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_valuations
    ADD CONSTRAINT job_valuations_pkey PRIMARY KEY (id);


--
-- Name: jpk_files jpk_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jpk_files
    ADD CONSTRAINT jpk_files_pkey PRIMARY KEY (id);


--
-- Name: kpir_entries kpir_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpir_entries
    ADD CONSTRAINT kpir_entries_pkey PRIMARY KEY (id);


--
-- Name: kpir_inventories kpir_inventories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpir_inventories
    ADD CONSTRAINT kpir_inventories_pkey PRIMARY KEY (id);


--
-- Name: kpir_overrides kpir_overrides_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpir_overrides
    ADD CONSTRAINT kpir_overrides_pkey PRIMARY KEY (company_id, source_key);


--
-- Name: ksef_auth_sessions ksef_auth_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_auth_sessions
    ADD CONSTRAINT ksef_auth_sessions_pkey PRIMARY KEY (id);


--
-- Name: ksef_auth_sessions ksef_auth_sessions_session_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_auth_sessions
    ADD CONSTRAINT ksef_auth_sessions_session_id_key UNIQUE (session_id);


--
-- Name: ksef_credentials ksef_credentials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_credentials
    ADD CONSTRAINT ksef_credentials_pkey PRIMARY KEY (id);


--
-- Name: ksef_error_logs ksef_error_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_error_logs
    ADD CONSTRAINT ksef_error_logs_pkey PRIMARY KEY (id);


--
-- Name: ksef_imported_invoices ksef_imported_invoices_company_id_ksef_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_company_id_ksef_number_key UNIQUE (company_id, ksef_number);


--
-- Name: ksef_imported_invoices ksef_imported_invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_pkey PRIMARY KEY (id);


--
-- Name: ksef_integrations ksef_integrations_company_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_integrations
    ADD CONSTRAINT ksef_integrations_company_id_key UNIQUE (company_id);


--
-- Name: ksef_integrations ksef_integrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_integrations
    ADD CONSTRAINT ksef_integrations_pkey PRIMARY KEY (id);


--
-- Name: ksef_send_passes ksef_send_passes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_send_passes
    ADD CONSTRAINT ksef_send_passes_pkey PRIMARY KEY (id);


--
-- Name: ksef_sync_runs ksef_sync_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_sync_runs
    ADD CONSTRAINT ksef_sync_runs_pkey PRIMARY KEY (id);


--
-- Name: ksef_xml_runs ksef_xml_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_xml_runs
    ADD CONSTRAINT ksef_xml_runs_pkey PRIMARY KEY (id);


--
-- Name: late_document_alerts late_document_alerts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.late_document_alerts
    ADD CONSTRAINT late_document_alerts_pkey PRIMARY KEY (id);


--
-- Name: leases leases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leases
    ADD CONSTRAINT leases_pkey PRIMARY KEY (id);


--
-- Name: legal_params legal_params_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legal_params
    ADD CONSTRAINT legal_params_pkey PRIMARY KEY (kind, year);


--
-- Name: mail_account_hidden mail_account_hidden_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_account_hidden
    ADD CONSTRAINT mail_account_hidden_pkey PRIMARY KEY (account_id, user_id, company_id);


--
-- Name: mail_account_members mail_account_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_account_members
    ADD CONSTRAINT mail_account_members_pkey PRIMARY KEY (account_id, user_id);


--
-- Name: mail_accounts mail_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_accounts
    ADD CONSTRAINT mail_accounts_pkey PRIMARY KEY (id);


--
-- Name: mail_misk_inbox_access mail_misk_inbox_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_misk_inbox_access
    ADD CONSTRAINT mail_misk_inbox_access_pkey PRIMARY KEY (company_id, user_id);


--
-- Name: mail_user_prefs mail_user_prefs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_user_prefs
    ADD CONSTRAINT mail_user_prefs_pkey PRIMARY KEY (user_id);


--
-- Name: message_attachments message_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_attachments
    ADD CONSTRAINT message_attachments_pkey PRIMARY KEY (id);


--
-- Name: message_signatures message_signatures_attachment_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_signatures
    ADD CONSTRAINT message_signatures_attachment_id_user_id_key UNIQUE (attachment_id, user_id);


--
-- Name: message_signatures message_signatures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_signatures
    ADD CONSTRAINT message_signatures_pkey PRIMARY KEY (id);


--
-- Name: message_templates message_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_templates
    ADD CONSTRAINT message_templates_pkey PRIMARY KEY (id);


--
-- Name: message_thread_members message_thread_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_thread_members
    ADD CONSTRAINT message_thread_members_pkey PRIMARY KEY (thread_id, user_id);


--
-- Name: message_threads message_threads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_threads
    ADD CONSTRAINT message_threads_pkey PRIMARY KEY (id);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);


--
-- Name: mf_submissions mf_submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mf_submissions
    ADD CONSTRAINT mf_submissions_pkey PRIMARY KEY (id);


--
-- Name: misk_applied_migrations misk_applied_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.misk_applied_migrations
    ADD CONSTRAINT misk_applied_migrations_pkey PRIMARY KEY (filename);


--
-- Name: misk_invoice_deliveries misk_invoice_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.misk_invoice_deliveries
    ADD CONSTRAINT misk_invoice_deliveries_pkey PRIMARY KEY (id);


--
-- Name: misk_invoice_deliveries misk_invoice_deliveries_sales_invoice_id_buyer_company_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.misk_invoice_deliveries
    ADD CONSTRAINT misk_invoice_deliveries_sales_invoice_id_buyer_company_id_key UNIQUE (sales_invoice_id, buyer_company_id);


--
-- Name: miska_action_log miska_action_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_action_log
    ADD CONSTRAINT miska_action_log_pkey PRIMARY KEY (id);


--
-- Name: miska_anomaly_dismissed miska_anomaly_dismissed_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_anomaly_dismissed
    ADD CONSTRAINT miska_anomaly_dismissed_pkey PRIMARY KEY (company_id, key);


--
-- Name: miska_chat_history miska_chat_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_chat_history
    ADD CONSTRAINT miska_chat_history_pkey PRIMARY KEY (user_id, company_id);


--
-- Name: miska_conversations miska_conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_conversations
    ADD CONSTRAINT miska_conversations_pkey PRIMARY KEY (id);


--
-- Name: miska_document_decisions miska_document_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_document_decisions
    ADD CONSTRAINT miska_document_decisions_pkey PRIMARY KEY (id);


--
-- Name: miska_help_bubble miska_help_bubble_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_help_bubble
    ADD CONSTRAINT miska_help_bubble_pkey PRIMARY KEY (user_id);


--
-- Name: miska_knowledge miska_knowledge_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_knowledge
    ADD CONSTRAINT miska_knowledge_pkey PRIMARY KEY (id);


--
-- Name: miska_learned_patterns miska_learned_patterns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_learned_patterns
    ADD CONSTRAINT miska_learned_patterns_pkey PRIMARY KEY (kind, pattern_key);


--
-- Name: miska_learning_events miska_learning_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_learning_events
    ADD CONSTRAINT miska_learning_events_pkey PRIMARY KEY (id);


--
-- Name: miska_reminders miska_reminders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_reminders
    ADD CONSTRAINT miska_reminders_pkey PRIMARY KEY (id);


--
-- Name: miska_suggestions miska_suggestions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_suggestions
    ADD CONSTRAINT miska_suggestions_pkey PRIMARY KEY (id);


--
-- Name: miska_user_prefs miska_user_prefs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_user_prefs
    ADD CONSTRAINT miska_user_prefs_pkey PRIMARY KEY (user_id);


--
-- Name: month_closing_changes month_closing_changes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.month_closing_changes
    ADD CONSTRAINT month_closing_changes_pkey PRIMARY KEY (id);


--
-- Name: month_closings month_closings_company_id_month_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.month_closings
    ADD CONSTRAINT month_closings_company_id_month_key UNIQUE (company_id, month);


--
-- Name: month_closings month_closings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.month_closings
    ADD CONSTRAINT month_closings_pkey PRIMARY KEY (id);


--
-- Name: monthly_checklists monthly_checklists_company_id_month_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.monthly_checklists
    ADD CONSTRAINT monthly_checklists_company_id_month_key UNIQUE (company_id, month);


--
-- Name: monthly_checklists monthly_checklists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.monthly_checklists
    ADD CONSTRAINT monthly_checklists_pkey PRIMARY KEY (id);


--
-- Name: notification_history notification_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_history
    ADD CONSTRAINT notification_history_pkey PRIMARY KEY (id);


--
-- Name: offer_costing_settings offer_costing_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offer_costing_settings
    ADD CONSTRAINT offer_costing_settings_pkey PRIMARY KEY (company_id);


--
-- Name: offer_item_synonyms offer_item_synonyms_company_id_phrase_norm_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offer_item_synonyms
    ADD CONSTRAINT offer_item_synonyms_company_id_phrase_norm_key UNIQUE (company_id, phrase_norm);


--
-- Name: offer_item_synonyms offer_item_synonyms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offer_item_synonyms
    ADD CONSTRAINT offer_item_synonyms_pkey PRIMARY KEY (id);


--
-- Name: office_client_settings office_client_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_client_settings
    ADD CONSTRAINT office_client_settings_pkey PRIMARY KEY (company_id);


--
-- Name: office_commission_offices office_commission_offices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_commission_offices
    ADD CONSTRAINT office_commission_offices_pkey PRIMARY KEY (company_id);


--
-- Name: office_commissions office_commissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_commissions
    ADD CONSTRAINT office_commissions_pkey PRIMARY KEY (id);


--
-- Name: office_saved_views office_saved_views_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_saved_views
    ADD CONSTRAINT office_saved_views_pkey PRIMARY KEY (id);


--
-- Name: office_staff_rates office_staff_rates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_staff_rates
    ADD CONSTRAINT office_staff_rates_pkey PRIMARY KEY (user_id);


--
-- Name: office_status_marks office_status_marks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_status_marks
    ADD CONSTRAINT office_status_marks_pkey PRIMARY KEY (company_id, period, kind);


--
-- Name: office_time_auto office_time_auto_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_time_auto
    ADD CONSTRAINT office_time_auto_pkey PRIMARY KEY (user_id, company_id, work_date);


--
-- Name: office_time_entries office_time_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_time_entries
    ADD CONSTRAINT office_time_entries_pkey PRIMARY KEY (id);


--
-- Name: office_time_settings office_time_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_time_settings
    ADD CONSTRAINT office_time_settings_pkey PRIMARY KEY (user_id);


--
-- Name: onboarding_need_groups onboarding_need_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_need_groups
    ADD CONSTRAINT onboarding_need_groups_pkey PRIMARY KEY (id);


--
-- Name: payroll_ai_validations payroll_ai_validations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_ai_validations
    ADD CONSTRAINT payroll_ai_validations_pkey PRIMARY KEY (id);


--
-- Name: payroll_audit_log payroll_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_audit_log
    ADD CONSTRAINT payroll_audit_log_pkey PRIMARY KEY (id);


--
-- Name: payroll_entries payroll_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_entries
    ADD CONSTRAINT payroll_entries_pkey PRIMARY KEY (id);


--
-- Name: payroll_lists payroll_lists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_lists
    ADD CONSTRAINT payroll_lists_pkey PRIMARY KEY (id);


--
-- Name: person_overlap_scans person_overlap_scans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_overlap_scans
    ADD CONSTRAINT person_overlap_scans_pkey PRIMARY KEY (company_id);


--
-- Name: person_overlaps person_overlaps_company_id_kind_person_kind_person_id_other_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_overlaps
    ADD CONSTRAINT person_overlaps_company_id_kind_person_kind_person_id_other_key UNIQUE (company_id, kind, person_kind, person_id, other_key);


--
-- Name: person_overlaps person_overlaps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_overlaps
    ADD CONSTRAINT person_overlaps_pkey PRIMARY KEY (id);


--
-- Name: personal_access_grants personal_access_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_access_grants
    ADD CONSTRAINT personal_access_grants_pkey PRIMARY KEY (id);


--
-- Name: personal_accounts personal_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_accounts
    ADD CONSTRAINT personal_accounts_pkey PRIMARY KEY (user_id);


--
-- Name: personal_ai_usage personal_ai_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_ai_usage
    ADD CONSTRAINT personal_ai_usage_pkey PRIMARY KEY (id);


--
-- Name: personal_plans personal_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_plans
    ADD CONSTRAINT personal_plans_pkey PRIMARY KEY (user_id);


--
-- Name: personal_tax_documents personal_tax_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_tax_documents
    ADD CONSTRAINT personal_tax_documents_pkey PRIMARY KEY (id);


--
-- Name: phone_claims phone_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phone_claims
    ADD CONSTRAINT phone_claims_pkey PRIMARY KEY (id);


--
-- Name: phone_demo_backup_266 phone_demo_backup_266_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phone_demo_backup_266
    ADD CONSTRAINT phone_demo_backup_266_pkey PRIMARY KEY (user_id);


--
-- Name: phone_verifications phone_verifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phone_verifications
    ADD CONSTRAINT phone_verifications_pkey PRIMARY KEY (id);


--
-- Name: pit_declarations pit_declarations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pit_declarations
    ADD CONSTRAINT pit_declarations_pkey PRIMARY KEY (id);


--
-- Name: pit_settings pit_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pit_settings
    ADD CONSTRAINT pit_settings_pkey PRIMARY KEY (company_id, year);


--
-- Name: pkd_checks pkd_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pkd_checks
    ADD CONSTRAINT pkd_checks_pkey PRIMARY KEY (id);


--
-- Name: planned_absences planned_absences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.planned_absences
    ADD CONSTRAINT planned_absences_pkey PRIMARY KEY (id);


--
-- Name: privacy_consents privacy_consents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.privacy_consents
    ADD CONSTRAINT privacy_consents_pkey PRIMARY KEY (id);


--
-- Name: privacy_consents privacy_consents_user_id_policy_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.privacy_consents
    ADD CONSTRAINT privacy_consents_user_id_policy_version_key UNIQUE (user_id, policy_version);


--
-- Name: product_departments product_departments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_departments
    ADD CONSTRAINT product_departments_pkey PRIMARY KEY (id);


--
-- Name: project_budget_alerts project_budget_alerts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_budget_alerts
    ADD CONSTRAINT project_budget_alerts_pkey PRIMARY KEY (project_id);


--
-- Name: project_budget_assignments project_budget_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_budget_assignments
    ADD CONSTRAINT project_budget_assignments_pkey PRIMARY KEY (id);


--
-- Name: project_budget_lines project_budget_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_budget_lines
    ADD CONSTRAINT project_budget_lines_pkey PRIMARY KEY (id);


--
-- Name: project_contracts project_contracts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contracts
    ADD CONSTRAINT project_contracts_pkey PRIMARY KEY (id);


--
-- Name: project_diary_entries project_diary_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_diary_entries
    ADD CONSTRAINT project_diary_entries_pkey PRIMARY KEY (id);


--
-- Name: project_expenses project_expenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_expenses
    ADD CONSTRAINT project_expenses_pkey PRIMARY KEY (id);


--
-- Name: projects projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);


--
-- Name: protocol_project_requests protocol_project_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_project_requests
    ADD CONSTRAINT protocol_project_requests_pkey PRIMARY KEY (id);


--
-- Name: protocol_writer_offers protocol_writer_offers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writer_offers
    ADD CONSTRAINT protocol_writer_offers_pkey PRIMARY KEY (id);


--
-- Name: protocol_writer_offers protocol_writer_offers_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writer_offers
    ADD CONSTRAINT protocol_writer_offers_token_key UNIQUE (token);


--
-- Name: protocol_writer_projects protocol_writer_projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writer_projects
    ADD CONSTRAINT protocol_writer_projects_pkey PRIMARY KEY (writer_id, project_id);


--
-- Name: protocol_writers protocol_writers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writers
    ADD CONSTRAINT protocol_writers_pkey PRIMARY KEY (id);


--
-- Name: protocol_writers protocol_writers_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writers
    ADD CONSTRAINT protocol_writers_token_key UNIQUE (token);


--
-- Name: public_tender_marks public_tender_marks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.public_tender_marks
    ADD CONSTRAINT public_tender_marks_pkey PRIMARY KEY (company_id, tender_id);


--
-- Name: public_tender_sync public_tender_sync_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.public_tender_sync
    ADD CONSTRAINT public_tender_sync_pkey PRIMARY KEY (source);


--
-- Name: public_tenders public_tenders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.public_tenders
    ADD CONSTRAINT public_tenders_pkey PRIMARY KEY (id);


--
-- Name: public_tenders public_tenders_source_source_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.public_tenders
    ADD CONSTRAINT public_tenders_source_source_id_key UNIQUE (source, source_id);


--
-- Name: purchase_invoice_payments purchase_invoice_payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_invoice_payments
    ADD CONSTRAINT purchase_invoice_payments_pkey PRIMARY KEY (id);


--
-- Name: purchase_notices purchase_notices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_notices
    ADD CONSTRAINT purchase_notices_pkey PRIMARY KEY (id);


--
-- Name: push_subscriptions push_subscriptions_endpoint_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint);


--
-- Name: push_subscriptions push_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: received_delivery_note_lines received_delivery_note_lines_note_id_line_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.received_delivery_note_lines
    ADD CONSTRAINT received_delivery_note_lines_note_id_line_no_key UNIQUE (note_id, line_no);


--
-- Name: received_delivery_note_lines received_delivery_note_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.received_delivery_note_lines
    ADD CONSTRAINT received_delivery_note_lines_pkey PRIMARY KEY (id);


--
-- Name: received_delivery_notes received_delivery_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.received_delivery_notes
    ADD CONSTRAINT received_delivery_notes_pkey PRIMARY KEY (id);


--
-- Name: record_comments record_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.record_comments
    ADD CONSTRAINT record_comments_pkey PRIMARY KEY (id);


--
-- Name: recurring_invoices recurring_invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_invoices
    ADD CONSTRAINT recurring_invoices_pkey PRIMARY KEY (id);


--
-- Name: referral_codes referral_codes_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_codes
    ADD CONSTRAINT referral_codes_code_key UNIQUE (code);


--
-- Name: referral_codes referral_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_codes
    ADD CONSTRAINT referral_codes_pkey PRIMARY KEY (id);


--
-- Name: referral_commissions referral_commissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_commissions
    ADD CONSTRAINT referral_commissions_pkey PRIMARY KEY (id);


--
-- Name: referral_commissions referral_commissions_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_commissions
    ADD CONSTRAINT referral_commissions_unique UNIQUE (source_invoice_id, level);


--
-- Name: referral_invoice_lines referral_invoice_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_invoice_lines
    ADD CONSTRAINT referral_invoice_lines_pkey PRIMARY KEY (invoice_id, kind);


--
-- Name: referrals referrals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_pkey PRIMARY KEY (id);


--
-- Name: sales_invoice_attachments sales_invoice_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_attachments
    ADD CONSTRAINT sales_invoice_attachments_pkey PRIMARY KEY (id);


--
-- Name: sales_invoice_items sales_invoice_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_items
    ADD CONSTRAINT sales_invoice_items_pkey PRIMARY KEY (id);


--
-- Name: sales_invoice_payments sales_invoice_payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_payments
    ADD CONSTRAINT sales_invoice_payments_pkey PRIMARY KEY (id);


--
-- Name: sales_invoices sales_invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoices
    ADD CONSTRAINT sales_invoices_pkey PRIMARY KEY (id);


--
-- Name: sales_offers sales_offers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_offers
    ADD CONSTRAINT sales_offers_pkey PRIMARY KEY (id);


--
-- Name: shop_connections shop_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_connections
    ADD CONSTRAINT shop_connections_pkey PRIMARY KEY (id);


--
-- Name: shop_orders shop_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_orders
    ADD CONSTRAINT shop_orders_pkey PRIMARY KEY (id);


--
-- Name: shop_settlement_ops shop_settlement_ops_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_settlement_ops
    ADD CONSTRAINT shop_settlement_ops_pkey PRIMARY KEY (id);


--
-- Name: site_protocols site_protocols_company_id_number_year_number_seq_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_protocols
    ADD CONSTRAINT site_protocols_company_id_number_year_number_seq_key UNIQUE (company_id, number_year, number_seq);


--
-- Name: site_protocols site_protocols_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_protocols
    ADD CONSTRAINT site_protocols_pkey PRIMARY KEY (id);


--
-- Name: site_work_entries site_work_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_work_entries
    ADD CONSTRAINT site_work_entries_pkey PRIMARY KEY (id);


--
-- Name: site_worker_assignments site_worker_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_worker_assignments
    ADD CONSTRAINT site_worker_assignments_pkey PRIMARY KEY (id);


--
-- Name: site_workers site_workers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_workers
    ADD CONSTRAINT site_workers_pkey PRIMARY KEY (id);


--
-- Name: supplier_prepaid_accounts supplier_prepaid_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_prepaid_accounts
    ADD CONSTRAINT supplier_prepaid_accounts_pkey PRIMARY KEY (id);


--
-- Name: system_settings system_settings_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_settings
    ADD CONSTRAINT system_settings_key_key UNIQUE (key);


--
-- Name: system_settings system_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_settings
    ADD CONSTRAINT system_settings_pkey PRIMARY KEY (id);


--
-- Name: tax_advisors tax_advisors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_advisors
    ADD CONSTRAINT tax_advisors_pkey PRIMARY KEY (id);


--
-- Name: tax_obligation_payments tax_obligation_payments_bank_transaction_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_obligation_payments
    ADD CONSTRAINT tax_obligation_payments_bank_transaction_id_key UNIQUE (bank_transaction_id);


--
-- Name: tax_obligation_payments tax_obligation_payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_obligation_payments
    ADD CONSTRAINT tax_obligation_payments_pkey PRIMARY KEY (id);


--
-- Name: tax_obligation_templates tax_obligation_templates_company_id_tax_type_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_obligation_templates
    ADD CONSTRAINT tax_obligation_templates_company_id_tax_type_key UNIQUE (company_id, tax_type);


--
-- Name: tax_obligation_templates tax_obligation_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_obligation_templates
    ADD CONSTRAINT tax_obligation_templates_pkey PRIMARY KEY (id);


--
-- Name: tax_obligations tax_obligations_company_id_month_tax_type_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_obligations
    ADD CONSTRAINT tax_obligations_company_id_month_tax_type_key UNIQUE (company_id, month, tax_type);


--
-- Name: tax_obligations tax_obligations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_obligations
    ADD CONSTRAINT tax_obligations_pkey PRIMARY KEY (id);


--
-- Name: tax_obligations_summary tax_obligations_summary_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_obligations_summary
    ADD CONSTRAINT tax_obligations_summary_pkey PRIMARY KEY (id);


--
-- Name: tax_returns tax_returns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_returns
    ADD CONSTRAINT tax_returns_pkey PRIMARY KEY (id);


--
-- Name: timesheets timesheets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timesheets
    ADD CONSTRAINT timesheets_pkey PRIMARY KEY (id);


--
-- Name: tire_appointments tire_appointments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_appointments
    ADD CONSTRAINT tire_appointments_pkey PRIMARY KEY (id);


--
-- Name: tire_charges tire_charges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_charges
    ADD CONSTRAINT tire_charges_pkey PRIMARY KEY (id);


--
-- Name: tire_customers tire_customers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_customers
    ADD CONSTRAINT tire_customers_pkey PRIMARY KEY (id);


--
-- Name: tire_events tire_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_events
    ADD CONSTRAINT tire_events_pkey PRIMARY KEY (id);


--
-- Name: tire_intake_drafts tire_intake_drafts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_intake_drafts
    ADD CONSTRAINT tire_intake_drafts_pkey PRIMARY KEY (id);


--
-- Name: tire_locations tire_locations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_locations
    ADD CONSTRAINT tire_locations_pkey PRIMARY KEY (id);


--
-- Name: tire_messages tire_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_messages
    ADD CONSTRAINT tire_messages_pkey PRIMARY KEY (id);


--
-- Name: tire_set_photos tire_set_photos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_set_photos
    ADD CONSTRAINT tire_set_photos_pkey PRIMARY KEY (id);


--
-- Name: tire_sets tire_sets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_sets
    ADD CONSTRAINT tire_sets_pkey PRIMARY KEY (id);


--
-- Name: tire_settings tire_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_settings
    ADD CONSTRAINT tire_settings_pkey PRIMARY KEY (company_id);


--
-- Name: tire_stays tire_stays_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_stays
    ADD CONSTRAINT tire_stays_pkey PRIMARY KEY (id);


--
-- Name: tire_vehicles tire_vehicles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_vehicles
    ADD CONSTRAINT tire_vehicles_pkey PRIMARY KEY (id);


--
-- Name: ui_translations ui_translations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ui_translations
    ADD CONSTRAINT ui_translations_pkey PRIMARY KEY (lang, source);


--
-- Name: usage_pricing usage_pricing_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_pricing
    ADD CONSTRAINT usage_pricing_pkey PRIMARY KEY (company_id);


--
-- Name: user_accountants user_accountants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_accountants
    ADD CONSTRAINT user_accountants_pkey PRIMARY KEY (id);


--
-- Name: user_accountants user_accountants_user_id_accountant_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_accountants
    ADD CONSTRAINT user_accountants_user_id_accountant_user_id_key UNIQUE (user_id, accountant_user_id);


--
-- Name: user_action_daily user_action_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_action_daily
    ADD CONSTRAINT user_action_daily_pkey PRIMARY KEY (id);


--
-- Name: user_activity_daily user_activity_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_activity_daily
    ADD CONSTRAINT user_activity_daily_pkey PRIMARY KEY (id);


--
-- Name: user_error_events user_error_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_error_events
    ADD CONSTRAINT user_error_events_pkey PRIMARY KEY (id);


--
-- Name: user_login_events user_login_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_login_events
    ADD CONSTRAINT user_login_events_pkey PRIMARY KEY (id);


--
-- Name: user_notices user_notices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_notices
    ADD CONSTRAINT user_notices_pkey PRIMARY KEY (user_id, notice);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: value_survey_ai_groups value_survey_ai_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.value_survey_ai_groups
    ADD CONSTRAINT value_survey_ai_groups_pkey PRIMARY KEY (id);


--
-- Name: value_survey value_survey_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.value_survey
    ADD CONSTRAINT value_survey_pkey PRIMARY KEY (user_id);


--
-- Name: vehicle_events vehicle_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_events
    ADD CONSTRAINT vehicle_events_pkey PRIMARY KEY (id);


--
-- Name: vehicle_mileage_months vehicle_mileage_months_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_mileage_months
    ADD CONSTRAINT vehicle_mileage_months_pkey PRIMARY KEY (id);


--
-- Name: vehicle_mileage_months vehicle_mileage_months_vehicle_id_month_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_mileage_months
    ADD CONSTRAINT vehicle_mileage_months_vehicle_id_month_key UNIQUE (vehicle_id, month);


--
-- Name: vehicle_routes vehicle_routes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_routes
    ADD CONSTRAINT vehicle_routes_pkey PRIMARY KEY (id);


--
-- Name: vehicle_trips vehicle_trips_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_trips
    ADD CONSTRAINT vehicle_trips_pkey PRIMARY KEY (id);


--
-- Name: vehicles vehicles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicles
    ADD CONSTRAINT vehicles_pkey PRIMARY KEY (id);


--
-- Name: visitor_chat_messages visitor_chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_chat_messages
    ADD CONSTRAINT visitor_chat_messages_pkey PRIMARY KEY (id);


--
-- Name: visitor_leads visitor_leads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_leads
    ADD CONSTRAINT visitor_leads_pkey PRIMARY KEY (id);


--
-- Name: voice_messages voice_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.voice_messages
    ADD CONSTRAINT voice_messages_pkey PRIMARY KEY (id);


--
-- Name: warehouse_categories warehouse_categories_company_id_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_categories
    ADD CONSTRAINT warehouse_categories_company_id_name_key UNIQUE (company_id, name);


--
-- Name: warehouse_categories warehouse_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_categories
    ADD CONSTRAINT warehouse_categories_pkey PRIMARY KEY (id);


--
-- Name: warehouse_item_aliases warehouse_item_aliases_company_id_item_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_item_aliases
    ADD CONSTRAINT warehouse_item_aliases_company_id_item_key_key UNIQUE (company_id, item_key);


--
-- Name: warehouse_item_aliases warehouse_item_aliases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_item_aliases
    ADD CONSTRAINT warehouse_item_aliases_pkey PRIMARY KEY (id);


--
-- Name: warehouse_items warehouse_items_company_id_item_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_items
    ADD CONSTRAINT warehouse_items_company_id_item_key_key UNIQUE (company_id, item_key);


--
-- Name: warehouse_items warehouse_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_items
    ADD CONSTRAINT warehouse_items_pkey PRIMARY KEY (id);


--
-- Name: warehouse_moves warehouse_moves_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_moves
    ADD CONSTRAINT warehouse_moves_pkey PRIMARY KEY (id);


--
-- Name: warehouse_sale_scans warehouse_sale_scans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_sale_scans
    ADD CONSTRAINT warehouse_sale_scans_pkey PRIMARY KEY (company_id, sale_ref);


--
-- Name: warehouse_scans warehouse_scans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_scans
    ADD CONSTRAINT warehouse_scans_pkey PRIMARY KEY (ksef_invoice_id);


--
-- Name: warehouse_stocktake_lines warehouse_stocktake_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_stocktake_lines
    ADD CONSTRAINT warehouse_stocktake_lines_pkey PRIMARY KEY (id);


--
-- Name: warehouse_stocktake_lines warehouse_stocktake_lines_stocktake_id_item_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_stocktake_lines
    ADD CONSTRAINT warehouse_stocktake_lines_stocktake_id_item_id_key UNIQUE (stocktake_id, item_id);


--
-- Name: warehouse_stocktakes warehouse_stocktakes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_stocktakes
    ADD CONSTRAINT warehouse_stocktakes_pkey PRIMARY KEY (id);


--
-- Name: whatsapp_messages whatsapp_messages_message_sid_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.whatsapp_messages
    ADD CONSTRAINT whatsapp_messages_message_sid_key UNIQUE (message_sid);


--
-- Name: whatsapp_messages whatsapp_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.whatsapp_messages
    ADD CONSTRAINT whatsapp_messages_pkey PRIMARY KEY (id);


--
-- Name: whatsapp_pending_invoices whatsapp_pending_invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.whatsapp_pending_invoices
    ADD CONSTRAINT whatsapp_pending_invoices_pkey PRIMARY KEY (id);


--
-- Name: work_protocols work_protocols_company_id_number_year_number_seq_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_protocols
    ADD CONSTRAINT work_protocols_company_id_number_year_number_seq_key UNIQUE (company_id, number_year, number_seq);


--
-- Name: work_protocols work_protocols_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_protocols
    ADD CONSTRAINT work_protocols_pkey PRIMARY KEY (id);


--
-- Name: zus_balances zus_balances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_balances
    ADD CONSTRAINT zus_balances_pkey PRIMARY KEY (id);


--
-- Name: zus_client_settings zus_client_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_client_settings
    ADD CONSTRAINT zus_client_settings_pkey PRIMARY KEY (company_id);


--
-- Name: zus_declarations zus_declarations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_declarations
    ADD CONSTRAINT zus_declarations_pkey PRIMARY KEY (id);


--
-- Name: zus_months zus_months_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_months
    ADD CONSTRAINT zus_months_pkey PRIMARY KEY (company_id, month);


--
-- Name: zus_registrations zus_registrations_company_id_person_key_kind_event_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_registrations
    ADD CONSTRAINT zus_registrations_company_id_person_key_kind_event_date_key UNIQUE (company_id, person_key, kind, event_date);


--
-- Name: zus_registrations zus_registrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_registrations
    ADD CONSTRAINT zus_registrations_pkey PRIMARY KEY (id);


--
-- Name: ai_answer_reviews_answer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_answer_reviews_answer_idx ON public.ai_answer_reviews USING btree (answer_id);


--
-- Name: ai_answer_reviews_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_answer_reviews_company_idx ON public.ai_answer_reviews USING btree (company_id, created_at DESC);


--
-- Name: ai_answer_reviews_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_answer_reviews_created_idx ON public.ai_answer_reviews USING btree (created_at DESC);


--
-- Name: ai_answers_company_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_answers_company_status_idx ON public.ai_assistant_answers USING btree (company_id, verification_status, created_at DESC);


--
-- Name: ai_assistant_answers_forwarded_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_assistant_answers_forwarded_idx ON public.ai_assistant_answers USING btree (company_id, forwarded_at) WHERE (forwarded_at IS NOT NULL);


--
-- Name: ai_assistant_answers_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_assistant_answers_phone_idx ON public.ai_assistant_answers USING btree (phone, created_at DESC) WHERE (phone IS NOT NULL);


--
-- Name: ai_assistant_usage_company_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_assistant_usage_company_created_idx ON public.ai_assistant_usage USING btree (company_id, created_at);


--
-- Name: ai_assistant_usage_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_assistant_usage_created_idx ON public.ai_assistant_usage USING btree (created_at);


--
-- Name: ai_token_usage_company_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_token_usage_company_created_idx ON public.ai_token_usage USING btree (company_id, created_at);


--
-- Name: aml_events_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX aml_events_company_idx ON public.aml_events USING btree (company_id, created_at DESC);


--
-- Name: aml_persons_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX aml_persons_company_idx ON public.aml_persons USING btree (company_id);


--
-- Name: aml_reports_office_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX aml_reports_office_idx ON public.aml_reports USING btree (office_key, created_at DESC);


--
-- Name: aml_trainings_office_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX aml_trainings_office_idx ON public.aml_trainings USING btree (office_key, trained_at DESC);


--
-- Name: api_rate_hits_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX api_rate_hits_lookup ON public.api_rate_hits USING btree (bucket, key_hash, created_at);


--
-- Name: approval_events_target_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX approval_events_target_idx ON public.approval_events USING btree (target_type, target_id);


--
-- Name: approval_paths_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX approval_paths_company_idx ON public.approval_paths USING btree (company_id, kind);


--
-- Name: attendance_worker_documents_open_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attendance_worker_documents_open_idx ON public.attendance_worker_documents USING btree (company_id) WHERE (important AND (handled_at IS NULL));


--
-- Name: attendance_worker_documents_pending_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attendance_worker_documents_pending_idx ON public.attendance_worker_documents USING btree (company_id) WHERE (review_status = 'pending'::text);


--
-- Name: attendance_worker_documents_valid_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attendance_worker_documents_valid_idx ON public.attendance_worker_documents USING btree (valid_until) WHERE ((valid_until IS NOT NULL) AND (replaced_by IS NULL));


--
-- Name: attendance_workers_sign_pending_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attendance_workers_sign_pending_idx ON public.attendance_workers USING btree (company_id) WHERE (contract_sign_status = ANY (ARRAY['to_sign'::text, 'signed'::text]));


--
-- Name: auth_email_codes_email_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX auth_email_codes_email_idx ON public.auth_email_codes USING btree (email_hash, created_at DESC);


--
-- Name: auth_email_codes_ip_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX auth_email_codes_ip_idx ON public.auth_email_codes USING btree (ip_hash, created_at DESC);


--
-- Name: auth_login_failures_email_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX auth_login_failures_email_idx ON public.auth_login_failures USING btree (email_hash, created_at DESC);


--
-- Name: auth_login_failures_ip_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX auth_login_failures_ip_idx ON public.auth_login_failures USING btree (ip_hash, created_at DESC);


--
-- Name: authority_inspections_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX authority_inspections_company_idx ON public.authority_inspections USING btree (company_id, created_at DESC);


--
-- Name: bank_transactions_financing_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bank_transactions_financing_idx ON public.bank_transactions USING btree (financing_id) WHERE (financing_id IS NOT NULL);


--
-- Name: booking_appointments_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX booking_appointments_company_idx ON public.booking_appointments USING btree (company_id, starts_at);


--
-- Name: booking_appointments_contractor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX booking_appointments_contractor_idx ON public.booking_appointments USING btree (company_id, contractor_key);


--
-- Name: booking_appointments_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX booking_appointments_phone_idx ON public.booking_appointments USING btree (company_id, customer_phone);


--
-- Name: booking_messages_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX booking_messages_company_idx ON public.booking_messages USING btree (company_id, created_at DESC);


--
-- Name: booking_messages_dedupe_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX booking_messages_dedupe_idx ON public.booking_messages USING btree (company_id, dedupe_key) WHERE (dedupe_key IS NOT NULL);


--
-- Name: booking_offers_open_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX booking_offers_open_idx ON public.booking_offers USING btree (company_id, customer_phone, status, created_at DESC);


--
-- Name: booking_resources_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX booking_resources_company_idx ON public.booking_resources USING btree (company_id, sort);


--
-- Name: booking_services_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX booking_services_company_idx ON public.booking_services USING btree (company_id, sort);


--
-- Name: booking_waitlist_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX booking_waitlist_company_idx ON public.booking_waitlist USING btree (company_id, status, date_from);


--
-- Name: business_trip_items_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_trip_items_company_idx ON public.business_trip_items USING btree (company_id);


--
-- Name: business_trip_items_document_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX business_trip_items_document_uq ON public.business_trip_items USING btree (document_id) WHERE (document_id IS NOT NULL);


--
-- Name: business_trip_items_purchase_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX business_trip_items_purchase_uq ON public.business_trip_items USING btree (purchase_id) WHERE (purchase_id IS NOT NULL);


--
-- Name: business_trip_items_trip_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX business_trip_items_trip_idx ON public.business_trip_items USING btree (trip_id);


--
-- Name: calendar_connections_user_provider_uidx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX calendar_connections_user_provider_uidx ON public.calendar_connections USING btree (user_id, provider);


--
-- Name: calendar_imported_events_key_uidx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX calendar_imported_events_key_uidx ON public.calendar_imported_events USING btree (connection_id, source, source_key);


--
-- Name: calendar_task_done_day_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calendar_task_done_day_idx ON public.calendar_task_done USING btree (user_id, day);


--
-- Name: companies_deleted_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX companies_deleted_at_idx ON public.companies USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);


--
-- Name: companies_demo_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX companies_demo_idx ON public.companies USING btree (demo_last_used_at) WHERE is_demo;


--
-- Name: companies_nip_active_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX companies_nip_active_unique ON public.companies USING btree (nip) WHERE ((deleted_at IS NULL) AND (nip IS NOT NULL));


--
-- Name: companies_owner_unverified_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX companies_owner_unverified_idx ON public.companies USING btree (created_at) WHERE (owner_verified_at IS NULL);


--
-- Name: company_admin_events_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_admin_events_company_idx ON public.company_admin_events USING btree (company_id, created_at DESC);


--
-- Name: company_custom_roles_name_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX company_custom_roles_name_uq ON public.company_custom_roles USING btree (company_id, lower(name));


--
-- Name: company_financing_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_financing_company_idx ON public.company_financing USING btree (company_id) WHERE (deleted_at IS NULL);


--
-- Name: company_financing_files_fin_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_financing_files_fin_idx ON public.company_financing_files USING btree (financing_id);


--
-- Name: company_invitations_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_invitations_company_idx ON public.company_invitations USING btree (company_id, status);


--
-- Name: company_invitations_email_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_invitations_email_idx ON public.company_invitations USING btree (lower(email)) WHERE (status = 'pending'::text);


--
-- Name: company_invitations_one_pending_request; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX company_invitations_one_pending_request ON public.company_invitations USING btree (company_id, user_id) WHERE ((kind = 'request'::text) AND (status = 'pending'::text));


--
-- Name: company_invitations_pending_request_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_invitations_pending_request_email ON public.company_invitations USING btree (company_id, lower(email)) WHERE ((kind = 'request'::text) AND (status = 'pending'::text));


--
-- Name: company_invitations_shared_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_invitations_shared_by_idx ON public.company_invitations USING btree (company_id, shared_by) WHERE (shared_by IS NOT NULL);


--
-- Name: company_licenses_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_licenses_company_idx ON public.company_licenses USING btree (company_id, valid_until);


--
-- Name: company_licenses_document_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_licenses_document_idx ON public.company_licenses USING btree (document_id);


--
-- Name: company_onboarding_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_onboarding_status_idx ON public.company_onboarding USING btree (status, updated_at DESC);


--
-- Name: company_stamp_uses_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_stamp_uses_company_idx ON public.company_stamp_uses USING btree (company_id, created_at DESC);


--
-- Name: company_stamps_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_stamps_company_idx ON public.company_stamps USING btree (company_id) WHERE (deleted_at IS NULL);


--
-- Name: company_users_custom_role_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_users_custom_role_idx ON public.company_users USING btree (custom_role_id) WHERE (custom_role_id IS NOT NULL);


--
-- Name: company_users_shared_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_users_shared_by_idx ON public.company_users USING btree (company_id, shared_by) WHERE (shared_by IS NOT NULL);


--
-- Name: costing_kit_items_kit_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX costing_kit_items_kit_idx ON public.costing_kit_items USING btree (kit_id);


--
-- Name: costing_kits_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX costing_kits_company_idx ON public.costing_kits USING btree (company_id);


--
-- Name: costing_material_purchases_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX costing_material_purchases_key_idx ON public.costing_material_purchases USING btree (company_id, purchase_key);


--
-- Name: costing_materials_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX costing_materials_company_idx ON public.costing_materials USING btree (company_id);


--
-- Name: costing_materials_purchase_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX costing_materials_purchase_key_idx ON public.costing_materials USING btree (company_id, purchase_key);


--
-- Name: costing_purchase_links_material_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX costing_purchase_links_material_idx ON public.costing_purchase_links USING btree (material_id);


--
-- Name: costing_purchase_scans_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX costing_purchase_scans_company_idx ON public.costing_purchase_scans USING btree (company_id);


--
-- Name: demo_leads_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX demo_leads_created_idx ON public.demo_leads USING btree (created_at DESC);


--
-- Name: demo_leads_email_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX demo_leads_email_idx ON public.demo_leads USING btree (lower(email));


--
-- Name: demo_leads_source_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX demo_leads_source_user_idx ON public.demo_leads USING btree (source_user_id) WHERE (source_user_id IS NOT NULL);


--
-- Name: documents_company_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX documents_company_created_idx ON public.documents USING btree (company_id, created_at);


--
-- Name: documents_company_file_sha256_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX documents_company_file_sha256_idx ON public.documents USING btree (company_id, file_sha256) WHERE (file_sha256 IS NOT NULL);


--
-- Name: documents_file_path_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX documents_file_path_idx ON public.documents USING btree (file_path);


--
-- Name: documents_photo_invoices_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX documents_photo_invoices_idx ON public.documents USING btree (company_id, document_type) WHERE ((duplicate_of IS NULL) AND (ksef_invoice_id IS NULL));


--
-- Name: equipment_inspections_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX equipment_inspections_company_idx ON public.equipment_inspections USING btree (company_id, due_date);


--
-- Name: equipment_inspections_subject_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX equipment_inspections_subject_idx ON public.equipment_inspections USING btree (subject_kind, subject_id);


--
-- Name: hr_payroll_recon_imports_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hr_payroll_recon_imports_company_idx ON public.hr_payroll_recon_imports USING btree (company_id, created_at DESC);


--
-- Name: hr_payroll_recon_marks_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX hr_payroll_recon_marks_uq ON public.hr_payroll_recon_marks USING btree (company_id, source, person_key);


--
-- Name: hr_postings_a1_until_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hr_postings_a1_until_idx ON public.hr_postings USING btree (a1_valid_until) WHERE (a1_valid_until IS NOT NULL);


--
-- Name: hr_postings_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hr_postings_company_idx ON public.hr_postings USING btree (company_id, start_date DESC);


--
-- Name: hr_postings_worker_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hr_postings_worker_idx ON public.hr_postings USING btree (worker_id) WHERE (worker_id IS NOT NULL);


--
-- Name: hr_required_documents_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX hr_required_documents_uniq ON public.hr_required_documents USING btree (company_id, lower("position"), kind);


--
-- Name: hr_timesheet_events_sheet_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hr_timesheet_events_sheet_idx ON public.hr_timesheet_events USING btree (timesheet_id, created_at);


--
-- Name: hr_timesheets_company_period_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hr_timesheets_company_period_idx ON public.hr_timesheets USING btree (company_id, period);


--
-- Name: hr_work_groups_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hr_work_groups_company_idx ON public.hr_work_groups USING btree (company_id);


--
-- Name: hr_work_groups_leaders_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hr_work_groups_leaders_idx ON public.hr_work_groups USING gin (leader_user_ids);


--
-- Name: idx_absences_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_absences_company ON public.absences USING btree (company_id, start_date DESC);


--
-- Name: idx_absences_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_absences_employee ON public.absences USING btree (employee_id);


--
-- Name: idx_accounting_notes_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_accounting_notes_company ON public.accounting_notes USING btree (company_id, issue_date DESC);


--
-- Name: idx_accounting_profiles_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_accounting_profiles_company ON public.accounting_profiles USING btree (company_id);


--
-- Name: idx_ai_analysis_message; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_analysis_message ON public.ai_document_analysis USING btree (whatsapp_message_id);


--
-- Name: idx_ai_analysis_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_analysis_status ON public.ai_document_analysis USING btree (processing_status);


--
-- Name: idx_ai_answers_escalated_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_answers_escalated_open ON public.ai_assistant_answers USING btree (escalated_at DESC) WHERE ((escalated_at IS NOT NULL) AND (admin_replied_at IS NULL) AND (reviewed_at IS NULL));


--
-- Name: idx_ai_assistant_answers_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_assistant_answers_company ON public.ai_assistant_answers USING btree (company_id, created_at DESC);


--
-- Name: idx_ai_assistant_answers_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_assistant_answers_created ON public.ai_assistant_answers USING btree (created_at DESC);


--
-- Name: idx_ai_assistant_answers_flagged; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_assistant_answers_flagged ON public.ai_assistant_answers USING btree (flagged, created_at DESC);


--
-- Name: idx_ai_assistant_answers_rating; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_assistant_answers_rating ON public.ai_assistant_answers USING btree (rating, created_at DESC);


--
-- Name: idx_ai_assistant_usage_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_assistant_usage_company ON public.ai_assistant_usage USING btree (company_id, created_at DESC);


--
-- Name: idx_ai_assistant_usage_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_assistant_usage_user ON public.ai_assistant_usage USING btree (user_id, created_at DESC);


--
-- Name: idx_ai_interactions_company_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_interactions_company_id ON public.ai_interactions USING btree (company_id);


--
-- Name: idx_ai_interactions_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_interactions_created_at ON public.ai_interactions USING btree (created_at);


--
-- Name: idx_ai_interactions_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_interactions_status ON public.ai_interactions USING btree (status);


--
-- Name: idx_ai_suggestions_company_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_suggestions_company_id ON public.ai_suggestions USING btree (company_id);


--
-- Name: idx_ai_suggestions_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_suggestions_created_at ON public.ai_suggestions USING btree (created_at);


--
-- Name: idx_ai_suggestions_module; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_suggestions_module ON public.ai_suggestions USING btree (module);


--
-- Name: idx_ai_suggestions_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_suggestions_status ON public.ai_suggestions USING btree (status);


--
-- Name: idx_ai_suggestions_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_suggestions_type ON public.ai_suggestions USING btree (suggestion_type);


--
-- Name: idx_ai_suggestions_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_suggestions_user_id ON public.ai_suggestions USING btree (user_id);


--
-- Name: idx_archived_invoices_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_archived_invoices_company ON public.archived_invoices USING btree (company_id, kind, issue_date DESC);


--
-- Name: idx_attendance_worker_documents_share_token; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_attendance_worker_documents_share_token ON public.attendance_worker_documents USING btree (share_token) WHERE (share_token IS NOT NULL);


--
-- Name: idx_attendance_worker_documents_worker; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_worker_documents_worker ON public.attendance_worker_documents USING btree (worker_id);


--
-- Name: idx_attendance_workers_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_workers_company ON public.attendance_workers USING btree (company_id);


--
-- Name: idx_bank_imports_file_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bank_imports_file_hash ON public.bank_imports USING btree (company_id, file_hash) WHERE (file_hash IS NOT NULL);


--
-- Name: idx_bank_transactions_account; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bank_transactions_account ON public.bank_transactions USING btree (company_id, bank_account_id, booking_date DESC);


--
-- Name: idx_bank_transactions_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bank_transactions_company ON public.bank_transactions USING btree (company_id, status, booking_date DESC);


--
-- Name: idx_bank_transactions_import; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bank_transactions_import ON public.bank_transactions USING btree (import_id);


--
-- Name: idx_bank_transactions_prepaid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bank_transactions_prepaid ON public.bank_transactions USING btree (prepaid_account_id) WHERE (prepaid_account_id IS NOT NULL);


--
-- Name: idx_bank_transactions_transfer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bank_transactions_transfer ON public.bank_transactions USING btree (company_id, transfer_kind) WHERE (transfer_kind IS NOT NULL);


--
-- Name: idx_business_trips_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_business_trips_company ON public.business_trips USING btree (company_id, start_at DESC);


--
-- Name: idx_calendar_connections_booking; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_calendar_connections_booking ON public.calendar_connections USING btree (booking_company_id) WHERE (booking_company_id IS NOT NULL);


--
-- Name: idx_calendar_imported_events_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_calendar_imported_events_start ON public.calendar_imported_events USING btree (connection_id, starts_at);


--
-- Name: idx_cash_register_reports_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cash_register_reports_company ON public.cash_register_reports USING btree (company_id, period_month);


--
-- Name: idx_cash_register_reports_document; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cash_register_reports_document ON public.cash_register_reports USING btree (document_id);


--
-- Name: idx_checklist_items_checklist; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_checklist_items_checklist ON public.checklist_items USING btree (checklist_id);


--
-- Name: idx_cit_adjustments_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cit_adjustments_company ON public.cit_adjustments USING btree (company_id, year);


--
-- Name: idx_client_notifications_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_client_notifications_company ON public.client_notifications USING btree (company_id);


--
-- Name: idx_client_notifications_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_client_notifications_status ON public.client_notifications USING btree (status);


--
-- Name: idx_client_notifications_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_client_notifications_user ON public.client_notifications USING btree (user_id);


--
-- Name: idx_comm_company_packages_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comm_company_packages_active ON public.comm_company_packages USING btree (company_id, channel) WHERE (status = 'active'::text);


--
-- Name: idx_comm_ledger_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comm_ledger_company ON public.comm_ledger USING btree (company_id, created_at DESC);


--
-- Name: idx_comm_ledger_message; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comm_ledger_message ON public.comm_ledger USING btree (message_id) WHERE (message_id IS NOT NULL);


--
-- Name: idx_comm_rates_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comm_rates_lookup ON public.comm_rates USING btree (channel, category, country, plan) WHERE active;


--
-- Name: idx_comm_topup_requests_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comm_topup_requests_pending ON public.comm_topup_requests USING btree (created_at DESC) WHERE (status = 'pending'::text);


--
-- Name: idx_company_access_events_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_access_events_company ON public.company_access_events USING btree (company_id, created_at DESC);


--
-- Name: idx_company_activity_actor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_activity_actor ON public.company_activity_log USING btree (actor, company_id, created_at DESC);


--
-- Name: idx_company_activity_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_activity_company ON public.company_activity_log USING btree (company_id, created_at DESC);


--
-- Name: idx_company_activity_op; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_activity_op ON public.company_activity_log USING btree (op_id);


--
-- Name: idx_company_activity_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_activity_parent ON public.company_activity_log USING btree (parent_key, created_at DESC) WHERE (parent_key IS NOT NULL);


--
-- Name: idx_company_activity_row; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_activity_row ON public.company_activity_log USING btree (table_name, row_key, created_at DESC);


--
-- Name: idx_company_bank_accounts_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_bank_accounts_company ON public.company_bank_accounts USING btree (company_id);


--
-- Name: idx_company_cash_entries_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_cash_entries_company ON public.company_cash_entries USING btree (company_id, entry_date);


--
-- Name: idx_company_cash_entries_history; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_cash_entries_history ON public.company_cash_entries USING btree (company_id, created_at DESC);


--
-- Name: idx_company_contracts_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_contracts_company ON public.company_contracts USING btree (company_id, category);


--
-- Name: idx_company_contracts_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_contracts_project ON public.company_contracts USING btree (project_id) WHERE (project_id IS NOT NULL);


--
-- Name: idx_company_grants_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_grants_company ON public.company_grants USING btree (company_id);


--
-- Name: idx_company_phones_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_phones_company ON public.company_phones USING btree (company_id);


--
-- Name: idx_company_phones_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_phones_phone ON public.company_phones USING btree (phone_number);


--
-- Name: idx_company_users_company_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_users_company_id ON public.company_users USING btree (company_id);


--
-- Name: idx_company_users_roles; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_users_roles ON public.company_users USING gin (roles);


--
-- Name: idx_company_users_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_users_user_id ON public.company_users USING btree (user_id);


--
-- Name: idx_conversations_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_conversations_company ON public.conversations USING btree (company_id);


--
-- Name: idx_conversations_contact_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_conversations_contact_phone ON public.conversations USING btree (contact_phone);


--
-- Name: idx_conversations_last_message; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_conversations_last_message ON public.conversations USING btree (last_message_at DESC);


--
-- Name: idx_conversations_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_conversations_status ON public.conversations USING btree (status);


--
-- Name: idx_customer_contacts_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_contacts_phone ON public.customer_contacts USING btree (company_id, phone) WHERE (phone IS NOT NULL);


--
-- Name: idx_customer_messages_api_sent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_messages_api_sent ON public.customer_messages USING btree (company_id, sent_at DESC) WHERE ((mode = 'api'::text) AND (direction = 'out'::text));


--
-- Name: idx_customer_messages_bill; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_messages_bill ON public.customer_messages USING btree (bill_status, sent_at) WHERE (bill_status = ANY (ARRAY['held'::text, 'charged'::text]));


--
-- Name: idx_customer_messages_contractor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_messages_contractor ON public.customer_messages USING btree (company_id, contractor_key, created_at DESC);


--
-- Name: idx_customer_messages_inbound; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_messages_inbound ON public.customer_messages USING btree (company_id, channel, from_address, created_at DESC) WHERE (direction = 'in'::text);


--
-- Name: idx_customer_messages_provider; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_messages_provider ON public.customer_messages USING btree (provider_message_id) WHERE (provider_message_id IS NOT NULL);


--
-- Name: idx_customer_messages_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_messages_status ON public.customer_messages USING btree (company_id, status) WHERE (status = ANY (ARRAY['pending_approval'::text, 'manual_ready'::text]));


--
-- Name: idx_customer_shared_files_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_shared_files_company ON public.customer_shared_files USING btree (company_id, created_at DESC);


--
-- Name: idx_document_handovers_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_document_handovers_company ON public.document_handovers USING btree (company_id, handover_date DESC);


--
-- Name: idx_document_status_history_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_document_status_history_company ON public.document_status_history USING btree (company_id, created_at DESC);


--
-- Name: idx_document_status_history_document; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_document_status_history_document ON public.document_status_history USING btree (document_id, created_at DESC);


--
-- Name: idx_document_status_history_ksef; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_document_status_history_ksef ON public.document_status_history USING btree (ksef_invoice_id, created_at DESC);


--
-- Name: idx_documents_bank_transaction_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_bank_transaction_id ON public.documents USING btree (bank_transaction_id) WHERE (bank_transaction_id IS NOT NULL);


--
-- Name: idx_documents_company_contract; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_company_contract ON public.documents USING btree (company_contract_id) WHERE (company_contract_id IS NOT NULL);


--
-- Name: idx_documents_company_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_company_created ON public.documents USING btree (company_id, created_at DESC);


--
-- Name: idx_documents_company_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_company_month ON public.documents USING btree (company_id, month);


--
-- Name: idx_documents_company_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_company_status ON public.documents USING btree (company_id, status);


--
-- Name: idx_documents_folder; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_folder ON public.documents USING btree (company_id, folder_key) WHERE (folder_key IS NOT NULL);


--
-- Name: idx_documents_insurance_policy_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_insurance_policy_id ON public.documents USING btree (insurance_policy_id) WHERE (insurance_policy_id IS NOT NULL);


--
-- Name: idx_documents_lease; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_lease ON public.documents USING btree (lease_id) WHERE (lease_id IS NOT NULL);


--
-- Name: idx_documents_project_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_project_id ON public.documents USING btree (project_id) WHERE (project_id IS NOT NULL);


--
-- Name: idx_documents_tax_authority; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_tax_authority ON public.documents USING btree (company_id, tax_authority) WHERE (tax_authority IS NOT NULL);


--
-- Name: idx_documents_to_verify; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_to_verify ON public.documents USING btree (company_id) WHERE (verification_status = 'to_verify'::text);


--
-- Name: idx_documents_vehicle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_documents_vehicle ON public.documents USING btree (vehicle_id) WHERE (vehicle_id IS NOT NULL);


--
-- Name: idx_email_inbound_log_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_inbound_log_company ON public.email_inbound_log USING btree (company_id, created_at DESC);


--
-- Name: idx_email_signatures_logo_token; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_email_signatures_logo_token ON public.email_signatures USING btree (logo_token);


--
-- Name: idx_employees_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employees_company ON public.employees USING btree (company_id, last_name);


--
-- Name: idx_employment_contracts_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employment_contracts_company ON public.employment_contracts USING btree (company_id, start_date DESC);


--
-- Name: idx_employment_contracts_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employment_contracts_employee ON public.employment_contracts USING btree (employee_id);


--
-- Name: idx_faq_patterns_intent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_faq_patterns_intent ON public.faq_patterns USING btree (intent_key);


--
-- Name: idx_fixed_asset_changes_asset; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fixed_asset_changes_asset ON public.fixed_asset_changes USING btree (asset_id);


--
-- Name: idx_fixed_assets_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fixed_assets_company ON public.fixed_assets USING btree (company_id);


--
-- Name: idx_gl_entries_company_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_gl_entries_company_date ON public.gl_entries USING btree (company_id, booking_date);


--
-- Name: idx_gl_lines_account; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_gl_lines_account ON public.gl_lines USING btree (company_id, account_number);


--
-- Name: idx_gl_lines_entry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_gl_lines_entry ON public.gl_lines USING btree (entry_id);


--
-- Name: idx_hr_alerts_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_alerts_company ON public.hr_alerts USING btree (company_id, status, due_date);


--
-- Name: idx_hr_alerts_contract; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_alerts_contract ON public.hr_alerts USING btree (contract_id);


--
-- Name: idx_hr_alerts_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_alerts_employee ON public.hr_alerts USING btree (employee_id);


--
-- Name: idx_hr_contract_register_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_contract_register_company ON public.hr_contract_register USING btree (company_id, created_at DESC);


--
-- Name: idx_hr_contract_register_end; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_contract_register_end ON public.hr_contract_register USING btree (end_date) WHERE (status = 'signed'::text);


--
-- Name: idx_hr_contract_register_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_contract_register_parent ON public.hr_contract_register USING btree (parent_id);


--
-- Name: idx_hr_contract_register_worker; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_contract_register_worker ON public.hr_contract_register USING btree (worker_id, created_at DESC);


--
-- Name: idx_hr_contract_templates_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_contract_templates_company ON public.hr_contract_templates USING btree (company_id, kind);


--
-- Name: idx_hr_documents_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_documents_company ON public.hr_documents USING btree (company_id, upload_date DESC);


--
-- Name: idx_hr_documents_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_documents_employee ON public.hr_documents USING btree (employee_id);


--
-- Name: idx_hr_sign_reminders_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_sign_reminders_company ON public.hr_contract_sign_reminders USING btree (company_id, sent_at DESC);


--
-- Name: idx_hr_sign_reminders_worker; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_sign_reminders_worker ON public.hr_contract_sign_reminders USING btree (worker_id, sent_at DESC);


--
-- Name: idx_ila_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ila_category ON public.invoice_line_allocations USING btree (category_id);


--
-- Name: idx_ila_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ila_company ON public.invoice_line_allocations USING btree (company_id);


--
-- Name: idx_ila_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ila_project ON public.invoice_line_allocations USING btree (project_id);


--
-- Name: idx_ila_scope; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ila_scope ON public.invoice_line_allocations USING btree (scope_id) WHERE (scope_id IS NOT NULL);


--
-- Name: idx_insurance_policies_company_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_insurance_policies_company_id ON public.insurance_policies USING btree (company_id);


--
-- Name: idx_insurance_policies_end_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_insurance_policies_end_date ON public.insurance_policies USING btree (end_date);


--
-- Name: idx_insurance_policies_next_payment_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_insurance_policies_next_payment_date ON public.insurance_policies USING btree (next_payment_date);


--
-- Name: idx_insurance_policies_vehicle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_insurance_policies_vehicle ON public.insurance_policies USING btree (vehicle_id) WHERE (vehicle_id IS NOT NULL);


--
-- Name: idx_integration_requests_company_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_integration_requests_company_id ON public.integration_requests USING btree (company_id);


--
-- Name: idx_integration_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_integration_requests_status ON public.integration_requests USING btree (status);


--
-- Name: idx_integration_requests_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_integration_requests_user_id ON public.integration_requests USING btree (user_id);


--
-- Name: idx_intent_logs_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_intent_logs_created ON public.intent_usage_logs USING btree (created_at);


--
-- Name: idx_intent_logs_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_intent_logs_type ON public.intent_usage_logs USING btree (intent_type);


--
-- Name: idx_intent_logs_type_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_intent_logs_type_created ON public.intent_usage_logs USING btree (intent_type, created_at);


--
-- Name: idx_intent_patterns_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_intent_patterns_active ON public.intent_patterns USING btree (is_active);


--
-- Name: idx_intent_patterns_priority; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_intent_patterns_priority ON public.intent_patterns USING btree (priority DESC);


--
-- Name: idx_intent_patterns_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_intent_patterns_type ON public.intent_patterns USING btree (intent_type);


--
-- Name: idx_investor_flows_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_investor_flows_company ON public.investor_flows USING btree (company_id, flow_date DESC);


--
-- Name: idx_investor_flows_stake; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_investor_flows_stake ON public.investor_flows USING btree (stake_id);


--
-- Name: idx_investor_stakes_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_investor_stakes_company ON public.investor_stakes USING btree (company_id);


--
-- Name: idx_investor_stakes_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_investor_stakes_email ON public.investor_stakes USING btree (lower(email));


--
-- Name: idx_investor_stakes_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_investor_stakes_user ON public.investor_stakes USING btree (user_id);


--
-- Name: idx_invoice_categories_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_categories_company ON public.invoice_categories USING btree (company_id, sort_order);


--
-- Name: idx_invoice_deductions_contract; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_deductions_contract ON public.invoice_deductions USING btree (contract_id) WHERE (contract_id IS NOT NULL);


--
-- Name: idx_invoice_deductions_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_deductions_invoice ON public.invoice_deductions USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);


--
-- Name: idx_invoice_deductions_ksef; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_deductions_ksef ON public.invoice_deductions USING btree (ksef_invoice_id) WHERE (ksef_invoice_id IS NOT NULL);


--
-- Name: idx_invoice_emails_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_emails_company ON public.invoice_emails USING btree (company_id, created_at DESC);


--
-- Name: idx_invoice_emails_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_emails_invoice ON public.invoice_emails USING btree (invoice_id, created_at DESC);


--
-- Name: idx_invoice_products_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_products_company ON public.invoice_products USING btree (company_id, active);


--
-- Name: idx_invoice_products_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_products_department ON public.invoice_products USING btree (department_id);


--
-- Name: idx_invoice_relations_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_relations_company ON public.invoice_relations USING btree (company_id);


--
-- Name: idx_invoice_relations_related; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_relations_related ON public.invoice_relations USING btree (related_invoice_id);


--
-- Name: idx_invoice_scopes_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_scopes_company ON public.invoice_scopes USING btree (company_id, sort_order);


--
-- Name: idx_invoice_stores_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoice_stores_company ON public.invoice_stores USING btree (company_id, sort_order);


--
-- Name: idx_jpk_files_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_jpk_files_company ON public.jpk_files USING btree (company_id, year, month);


--
-- Name: idx_kii_wz_numbers; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_kii_wz_numbers ON public.ksef_imported_invoices USING gin (wz_numbers) WHERE (wz_numbers IS NOT NULL);


--
-- Name: idx_kpir_entries_company_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_kpir_entries_company_date ON public.kpir_entries USING btree (company_id, entry_date);


--
-- Name: idx_kpir_inventories_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_kpir_inventories_company ON public.kpir_inventories USING btree (company_id, inventory_date);


--
-- Name: idx_ksef_auth_sessions_company_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_auth_sessions_company_id ON public.ksef_auth_sessions USING btree (company_id);


--
-- Name: idx_ksef_auth_sessions_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_auth_sessions_expires_at ON public.ksef_auth_sessions USING btree (expires_at);


--
-- Name: idx_ksef_auth_sessions_nip; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_auth_sessions_nip ON public.ksef_auth_sessions USING btree (nip);


--
-- Name: idx_ksef_auth_sessions_session_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_auth_sessions_session_id ON public.ksef_auth_sessions USING btree (session_id);


--
-- Name: idx_ksef_error_logs_endpoint; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_error_logs_endpoint ON public.ksef_error_logs USING btree (endpoint);


--
-- Name: idx_ksef_error_logs_ksef_error_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_error_logs_ksef_error_code ON public.ksef_error_logs USING btree (ksef_error_code);


--
-- Name: idx_ksef_error_logs_user_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_error_logs_user_created ON public.ksef_error_logs USING btree (user_id, created_at DESC);


--
-- Name: idx_ksef_imported_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_category ON public.ksef_imported_invoices USING btree (category_id) WHERE (category_id IS NOT NULL);


--
-- Name: idx_ksef_imported_company_nip; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_company_nip ON public.ksef_imported_invoices USING btree (company_id, seller_nip) WHERE (store_id IS NOT NULL);


--
-- Name: idx_ksef_imported_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_due ON public.ksef_imported_invoices USING btree (company_id, due_date) WHERE (due_date IS NOT NULL);


--
-- Name: idx_ksef_imported_invoices_booking; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_invoices_booking ON public.ksef_imported_invoices USING btree (company_id, booking_type);


--
-- Name: idx_ksef_imported_invoices_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_invoices_company ON public.ksef_imported_invoices USING btree (company_id, subject_type, issue_date DESC);


--
-- Name: idx_ksef_imported_invoices_misk_sales; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_invoices_misk_sales ON public.ksef_imported_invoices USING btree (misk_sales_invoice_id) WHERE (misk_sales_invoice_id IS NOT NULL);


--
-- Name: idx_ksef_imported_invoices_photo_review; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_invoices_photo_review ON public.ksef_imported_invoices USING btree (company_id) WHERE (photo_review_status = 'pending'::text);


--
-- Name: idx_ksef_imported_invoices_private; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_invoices_private ON public.ksef_imported_invoices USING btree (company_id, private_status) WHERE (private_status IS NOT NULL);


--
-- Name: idx_ksef_imported_invoices_refund; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_invoices_refund ON public.ksef_imported_invoices USING btree (company_id, refund_status) WHERE (refund_status IS NOT NULL);


--
-- Name: idx_ksef_imported_invoices_related; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_invoices_related ON public.ksef_imported_invoices USING btree (related_invoice_id) WHERE (related_invoice_id IS NOT NULL);


--
-- Name: idx_ksef_imported_invoices_review; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_invoices_review ON public.ksef_imported_invoices USING btree (company_id, review_status);


--
-- Name: idx_ksef_imported_lease; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_lease ON public.ksef_imported_invoices USING btree (lease_id) WHERE (lease_id IS NOT NULL);


--
-- Name: idx_ksef_imported_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_project ON public.ksef_imported_invoices USING btree (project_id) WHERE (project_id IS NOT NULL);


--
-- Name: idx_ksef_imported_scope; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_scope ON public.ksef_imported_invoices USING btree (scope_id) WHERE (scope_id IS NOT NULL);


--
-- Name: idx_ksef_imported_store; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_store ON public.ksef_imported_invoices USING btree (store_id) WHERE (store_id IS NOT NULL);


--
-- Name: idx_ksef_imported_vehicle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_imported_vehicle ON public.ksef_imported_invoices USING btree (vehicle_id) WHERE (vehicle_id IS NOT NULL);


--
-- Name: idx_ksef_integrations_certificate_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_integrations_certificate_status ON public.ksef_integrations USING btree (certificate_status);


--
-- Name: idx_ksef_integrations_company_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_integrations_company_id ON public.ksef_integrations USING btree (company_id);


--
-- Name: idx_ksef_integrations_nip; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_integrations_nip ON public.ksef_integrations USING btree (nip);


--
-- Name: idx_ksef_sync_runs_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ksef_sync_runs_company ON public.ksef_sync_runs USING btree (company_id, started_at DESC);


--
-- Name: idx_late_document_alerts_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_late_document_alerts_company ON public.late_document_alerts USING btree (company_id, status, created_at DESC);


--
-- Name: idx_leases_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leases_company ON public.leases USING btree (company_id);


--
-- Name: idx_leases_vehicle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leases_vehicle ON public.leases USING btree (vehicle_id) WHERE (vehicle_id IS NOT NULL);


--
-- Name: idx_mail_account_hidden_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_account_hidden_user ON public.mail_account_hidden USING btree (user_id);


--
-- Name: idx_mail_account_members_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_account_members_user ON public.mail_account_members USING btree (user_id);


--
-- Name: idx_mail_accounts_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_accounts_user ON public.mail_accounts USING btree (user_id);


--
-- Name: idx_message_attachments_path; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_message_attachments_path ON public.message_attachments USING btree (file_path);


--
-- Name: idx_message_attachments_thread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_message_attachments_thread ON public.message_attachments USING btree (thread_id);


--
-- Name: idx_message_signatures_path; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_message_signatures_path ON public.message_signatures USING btree (signed_file_path);


--
-- Name: idx_message_thread_members_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_message_thread_members_user ON public.message_thread_members USING btree (user_id);


--
-- Name: idx_message_threads_case; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_message_threads_case ON public.message_threads USING btree (company_id, case_status, waiting_since) WHERE (case_status IS NOT NULL);


--
-- Name: idx_message_threads_case_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_message_threads_case_client ON public.message_threads USING btree (client_user_id, company_id) WHERE (case_status IS NOT NULL);


--
-- Name: idx_message_threads_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_message_threads_company ON public.message_threads USING btree (company_id, last_message_at DESC);


--
-- Name: idx_messages_reply_to; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_reply_to ON public.messages USING btree (reply_to_id) WHERE (reply_to_id IS NOT NULL);


--
-- Name: idx_messages_thread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_thread ON public.messages USING btree (thread_id, created_at);


--
-- Name: idx_mf_submissions_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mf_submissions_source ON public.mf_submissions USING btree (company_id, source, source_id);


--
-- Name: idx_misk_invoice_deliveries_buyer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_misk_invoice_deliveries_buyer ON public.misk_invoice_deliveries USING btree (buyer_company_id);


--
-- Name: idx_miska_action_log_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_miska_action_log_user ON public.miska_action_log USING btree (user_id, created_at DESC);


--
-- Name: idx_miska_knowledge_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_miska_knowledge_active ON public.miska_knowledge USING btree (company_id, created_at DESC) WHERE active;


--
-- Name: idx_miska_suggestions_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_miska_suggestions_company ON public.miska_suggestions USING btree (company_id);


--
-- Name: idx_miska_suggestions_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_miska_suggestions_created ON public.miska_suggestions USING btree (created_at DESC);


--
-- Name: idx_miska_user_prefs_brief; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_miska_user_prefs_brief ON public.miska_user_prefs USING btree (brief_hour) WHERE brief_enabled;


--
-- Name: idx_month_closing_changes_closing; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_month_closing_changes_closing ON public.month_closing_changes USING btree (closing_id);


--
-- Name: idx_month_closing_changes_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_month_closing_changes_open ON public.month_closing_changes USING btree (company_id) WHERE (acknowledged_at IS NULL);


--
-- Name: idx_month_closings_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_month_closings_status ON public.month_closings USING btree (status);


--
-- Name: idx_monthly_checklists_company_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_monthly_checklists_company_month ON public.monthly_checklists USING btree (company_id, month);


--
-- Name: idx_notification_history_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notification_history_company ON public.notification_history USING btree (company_id);


--
-- Name: idx_notification_history_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notification_history_month ON public.notification_history USING btree (month);


--
-- Name: idx_office_commissions_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_office_commissions_invoice ON public.office_commissions USING btree (commission_invoice_id) WHERE (commission_invoice_id IS NOT NULL);


--
-- Name: idx_office_commissions_office; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_office_commissions_office ON public.office_commissions USING btree (office_company_id, created_at DESC);


--
-- Name: idx_office_saved_views_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_office_saved_views_user ON public.office_saved_views USING btree (user_id);


--
-- Name: idx_office_time_auto_company_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_office_time_auto_company_date ON public.office_time_auto USING btree (company_id, work_date);


--
-- Name: idx_office_time_entries_company_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_office_time_entries_company_date ON public.office_time_entries USING btree (company_id, work_date);


--
-- Name: idx_office_time_entries_running; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_office_time_entries_running ON public.office_time_entries USING btree (user_id) WHERE ((source = 'timer'::text) AND (ended_at IS NULL));


--
-- Name: idx_office_time_entries_user_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_office_time_entries_user_date ON public.office_time_entries USING btree (user_id, work_date);


--
-- Name: idx_payroll_ai_validations_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_ai_validations_company ON public.payroll_ai_validations USING btree (company_id);


--
-- Name: idx_payroll_ai_validations_list; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_ai_validations_list ON public.payroll_ai_validations USING btree (payroll_list_id);


--
-- Name: idx_payroll_audit_log_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_audit_log_company ON public.payroll_audit_log USING btree (company_id);


--
-- Name: idx_payroll_audit_log_list; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_audit_log_list ON public.payroll_audit_log USING btree (payroll_list_id, created_at DESC);


--
-- Name: idx_payroll_entries_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_entries_company ON public.payroll_entries USING btree (company_id);


--
-- Name: idx_payroll_entries_contract; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_entries_contract ON public.payroll_entries USING btree (contract_id);


--
-- Name: idx_payroll_entries_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_entries_employee ON public.payroll_entries USING btree (employee_id);


--
-- Name: idx_payroll_entries_list; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_entries_list ON public.payroll_entries USING btree (payroll_list_id);


--
-- Name: idx_payroll_lists_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_lists_company ON public.payroll_lists USING btree (company_id, created_at DESC);


--
-- Name: idx_person_overlaps_company_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_overlaps_company_open ON public.person_overlaps USING btree (company_id) WHERE ((status = 'open'::text) AND (gone_at IS NULL));


--
-- Name: idx_person_overlaps_invoices; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_overlaps_invoices ON public.person_overlaps USING gin (invoice_ids);


--
-- Name: idx_person_overlaps_person; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_overlaps_person ON public.person_overlaps USING btree (person_kind, person_id);


--
-- Name: idx_personal_access_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_personal_access_email ON public.personal_access_grants USING btree (lower(advisor_email)) WHERE (status = 'active'::text);


--
-- Name: idx_personal_access_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_personal_access_owner ON public.personal_access_grants USING btree (owner_user_id);


--
-- Name: idx_personal_ai_usage_user_norm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_personal_ai_usage_user_norm ON public.personal_ai_usage USING btree (user_id, question_norm);


--
-- Name: idx_personal_ai_usage_user_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_personal_ai_usage_user_time ON public.personal_ai_usage USING btree (user_id, created_at DESC);


--
-- Name: idx_personal_tax_documents_user_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_personal_tax_documents_user_year ON public.personal_tax_documents USING btree (user_id, year);


--
-- Name: idx_pip_bank_tx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pip_bank_tx ON public.purchase_invoice_payments USING btree (bank_transaction_id) WHERE (bank_transaction_id IS NOT NULL);


--
-- Name: idx_pip_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pip_company ON public.purchase_invoice_payments USING btree (company_id, payment_date);


--
-- Name: idx_pip_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pip_invoice ON public.purchase_invoice_payments USING btree (ksef_invoice_id);


--
-- Name: idx_pit_declarations_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pit_declarations_company ON public.pit_declarations USING btree (company_id, tax_year);


--
-- Name: idx_pit_declarations_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pit_declarations_employee ON public.pit_declarations USING btree (employee_id);


--
-- Name: idx_pit_declarations_list; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pit_declarations_list ON public.pit_declarations USING btree (payroll_list_id);


--
-- Name: idx_project_budget_alerts_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_budget_alerts_company ON public.project_budget_alerts USING btree (company_id);


--
-- Name: idx_project_budget_assignments_line; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_budget_assignments_line ON public.project_budget_assignments USING btree (line_id);


--
-- Name: idx_project_budget_lines_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_budget_lines_company ON public.project_budget_lines USING btree (company_id);


--
-- Name: idx_project_budget_lines_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_budget_lines_project ON public.project_budget_lines USING btree (project_id, sort_order);


--
-- Name: idx_project_contracts_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_contracts_company ON public.project_contracts USING btree (company_id);


--
-- Name: idx_project_contracts_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_contracts_project ON public.project_contracts USING btree (project_id);


--
-- Name: idx_project_contracts_short_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_contracts_short_due ON public.project_contracts USING btree (retention_short_due_date) WHERE (short_reminder_sent_at IS NULL);


--
-- Name: idx_project_diary_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_diary_company ON public.project_diary_entries USING btree (company_id);


--
-- Name: idx_project_diary_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_diary_project ON public.project_diary_entries USING btree (project_id, entry_date DESC);


--
-- Name: idx_projects_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_projects_company ON public.projects USING btree (company_id);


--
-- Name: idx_projects_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_projects_due ON public.projects USING btree (retention_due_date) WHERE (reminder_sent_at IS NULL);


--
-- Name: idx_public_tenders_deadline; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_public_tenders_deadline ON public.public_tenders USING btree (deadline_at);


--
-- Name: idx_public_tenders_dedupe; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_public_tenders_dedupe ON public.public_tenders USING btree (dedupe_key);


--
-- Name: idx_public_tenders_published; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_public_tenders_published ON public.public_tenders USING btree (published_at DESC);


--
-- Name: idx_public_tenders_tender_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_public_tenders_tender_id ON public.public_tenders USING btree (tender_id);


--
-- Name: idx_purchase_notices_company_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_purchase_notices_company_status ON public.purchase_notices USING btree (company_id, status, purchase_date DESC);


--
-- Name: idx_purchase_notices_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_purchase_notices_invoice ON public.purchase_notices USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);


--
-- Name: idx_rdn_company_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rdn_company_date ON public.received_delivery_notes USING btree (company_id, issue_date);


--
-- Name: idx_rdn_company_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rdn_company_key ON public.received_delivery_notes USING btree (company_id, number_key);


--
-- Name: idx_rdn_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rdn_invoice ON public.received_delivery_notes USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);


--
-- Name: idx_rdnl_company_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rdnl_company_project ON public.received_delivery_note_lines USING btree (company_id, project_id);


--
-- Name: idx_recurring_invoices_buyer_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_recurring_invoices_buyer_company ON public.recurring_invoices USING btree (buyer_company_id);


--
-- Name: idx_recurring_invoices_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_recurring_invoices_company ON public.recurring_invoices USING btree (company_id);


--
-- Name: idx_recurring_invoices_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_recurring_invoices_due ON public.recurring_invoices USING btree (active, next_run);


--
-- Name: idx_referral_codes_accountant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referral_codes_accountant ON public.accountant_referral_codes USING btree (accountant_user_id);


--
-- Name: idx_referral_codes_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referral_codes_code ON public.accountant_referral_codes USING btree (code);


--
-- Name: idx_referral_codes_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referral_codes_company ON public.referral_codes USING btree (company_id) WHERE (company_id IS NOT NULL);


--
-- Name: idx_referral_commissions_beneficiary; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referral_commissions_beneficiary ON public.referral_commissions USING btree (beneficiary_user_id, status);


--
-- Name: idx_referral_commissions_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referral_commissions_code ON public.referral_commissions USING btree (beneficiary_code_id, status);


--
-- Name: idx_referral_commissions_referral; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referral_commissions_referral ON public.referral_commissions USING btree (referral_id);


--
-- Name: idx_referral_invoice_lines_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referral_invoice_lines_code ON public.referral_invoice_lines USING btree (code_id) WHERE (code_id IS NOT NULL);


--
-- Name: idx_referral_invoice_lines_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referral_invoice_lines_user ON public.referral_invoice_lines USING btree (user_id) WHERE (user_id IS NOT NULL);


--
-- Name: idx_referrals_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referrals_company ON public.referrals USING btree (referred_company_id);


--
-- Name: idx_referrals_level2; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referrals_level2 ON public.referrals USING btree (level2_user_id) WHERE (level2_user_id IS NOT NULL);


--
-- Name: idx_referrals_level2_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referrals_level2_code ON public.referrals USING btree (level2_code_id) WHERE (level2_code_id IS NOT NULL);


--
-- Name: idx_referrals_level3_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referrals_level3_code ON public.referrals USING btree (level3_code_id) WHERE (level3_code_id IS NOT NULL);


--
-- Name: idx_referrals_nip; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referrals_nip ON public.referrals USING btree (referred_nip) WHERE (referred_nip IS NOT NULL);


--
-- Name: idx_referrals_referrer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referrals_referrer ON public.referrals USING btree (referrer_user_id);


--
-- Name: idx_referrals_referrer_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referrals_referrer_code ON public.referrals USING btree (referrer_code_id);


--
-- Name: idx_sales_invoice_items_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sales_invoice_items_invoice ON public.sales_invoice_items USING btree (invoice_id, "position");


--
-- Name: idx_sales_invoices_company_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sales_invoices_company_date ON public.sales_invoices USING btree (company_id, issue_date DESC);


--
-- Name: idx_sales_invoices_company_kind; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sales_invoices_company_kind ON public.sales_invoices USING btree (company_id, kind);


--
-- Name: idx_sales_invoices_ksef_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sales_invoices_ksef_status ON public.sales_invoices USING btree (company_id, ksef_status);


--
-- Name: idx_sales_invoices_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sales_invoices_project ON public.sales_invoices USING btree (project_id) WHERE (project_id IS NOT NULL);


--
-- Name: idx_sales_offers_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sales_offers_company ON public.sales_offers USING btree (company_id, issue_date DESC);


--
-- Name: idx_sales_offers_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sales_offers_invoice ON public.sales_offers USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);


--
-- Name: idx_sales_offers_kind; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sales_offers_kind ON public.sales_offers USING btree (company_id, doc_kind, issue_date DESC);


--
-- Name: idx_shop_ops_company_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shop_ops_company_date ON public.shop_settlement_ops USING btree (company_id, op_date DESC);


--
-- Name: idx_shop_ops_payment; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shop_ops_payment ON public.shop_settlement_ops USING btree (company_id, payment_id) WHERE (payment_id IS NOT NULL);


--
-- Name: idx_shop_ops_payout; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shop_ops_payout ON public.shop_settlement_ops USING btree (payout_op_id) WHERE (payout_op_id IS NOT NULL);


--
-- Name: idx_shop_orders_company_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shop_orders_company_date ON public.shop_orders USING btree (company_id, order_date DESC);


--
-- Name: idx_shop_orders_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shop_orders_invoice ON public.shop_orders USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);


--
-- Name: idx_shop_orders_payment; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_shop_orders_payment ON public.shop_orders USING btree (company_id, payment_id) WHERE (payment_id IS NOT NULL);


--
-- Name: idx_sia_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sia_invoice ON public.sales_invoice_attachments USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);


--
-- Name: idx_sia_ksef; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sia_ksef ON public.sales_invoice_attachments USING btree (ksef_invoice_id) WHERE (ksef_invoice_id IS NOT NULL);


--
-- Name: idx_sip_archived; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sip_archived ON public.sales_invoice_payments USING btree (archived_invoice_id) WHERE (archived_invoice_id IS NOT NULL);


--
-- Name: idx_sip_bank_tx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sip_bank_tx ON public.sales_invoice_payments USING btree (bank_transaction_id) WHERE (bank_transaction_id IS NOT NULL);


--
-- Name: idx_sip_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sip_company ON public.sales_invoice_payments USING btree (company_id, payment_date);


--
-- Name: idx_sip_import_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sip_import_batch ON public.sales_invoice_payments USING btree (import_batch_id) WHERE (import_batch_id IS NOT NULL);


--
-- Name: idx_sip_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sip_invoice ON public.sales_invoice_payments USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);


--
-- Name: idx_sip_ksef; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sip_ksef ON public.sales_invoice_payments USING btree (ksef_invoice_id) WHERE (ksef_invoice_id IS NOT NULL);


--
-- Name: idx_site_assign_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_site_assign_project ON public.site_worker_assignments USING btree (project_id);


--
-- Name: idx_site_assign_worker; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_site_assign_worker ON public.site_worker_assignments USING btree (worker_id, date_to);


--
-- Name: idx_site_entries_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_site_entries_company ON public.site_work_entries USING btree (company_id, status);


--
-- Name: idx_site_entries_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_site_entries_project ON public.site_work_entries USING btree (project_id, work_date);


--
-- Name: idx_site_entries_worker; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_site_entries_worker ON public.site_work_entries USING btree (worker_id, work_date);


--
-- Name: idx_site_workers_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_site_workers_phone ON public.site_workers USING btree (phone) WHERE active;


--
-- Name: idx_supplier_prepaid_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_supplier_prepaid_company ON public.supplier_prepaid_accounts USING btree (company_id);


--
-- Name: idx_system_settings_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_system_settings_key ON public.system_settings USING btree (key);


--
-- Name: idx_tax_obligations_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_obligations_company ON public.tax_obligations USING btree (company_id);


--
-- Name: idx_tax_obligations_company_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_obligations_company_month ON public.tax_obligations USING btree (company_id, month);


--
-- Name: idx_tax_obligations_due_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_obligations_due_date ON public.tax_obligations USING btree (due_date);


--
-- Name: idx_tax_obligations_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_obligations_month ON public.tax_obligations USING btree (month);


--
-- Name: idx_tax_obligations_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_obligations_status ON public.tax_obligations USING btree (status);


--
-- Name: idx_tax_obligations_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_obligations_type ON public.tax_obligations USING btree (tax_type);


--
-- Name: idx_tax_returns_company_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_returns_company_year ON public.tax_returns USING btree (company_id, year);


--
-- Name: idx_tax_returns_user_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_returns_user_year ON public.tax_returns USING btree (user_id, year);


--
-- Name: idx_tax_summary_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_summary_month ON public.tax_obligations_summary USING btree (month);


--
-- Name: idx_tax_summary_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tax_summary_user ON public.tax_obligations_summary USING btree (user_id);


--
-- Name: idx_templates_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_templates_category ON public.message_templates USING btree (category);


--
-- Name: idx_timesheets_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_timesheets_company ON public.timesheets USING btree (company_id, work_date DESC);


--
-- Name: idx_timesheets_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_timesheets_employee ON public.timesheets USING btree (employee_id);


--
-- Name: idx_top_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_top_company ON public.tax_obligation_payments USING btree (company_id);


--
-- Name: idx_top_obligation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_top_obligation ON public.tax_obligation_payments USING btree (obligation_id);


--
-- Name: idx_user_accountants_accountant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_accountants_accountant ON public.user_accountants USING btree (accountant_user_id);


--
-- Name: idx_user_accountants_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_accountants_user ON public.user_accountants USING btree (user_id);


--
-- Name: idx_user_login_events_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_login_events_user ON public.user_login_events USING btree (user_id, logged_in_at DESC);


--
-- Name: idx_users_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_phone ON public.users USING btree (phone);


--
-- Name: idx_vehicle_events_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_events_company ON public.vehicle_events USING btree (company_id, created_at);


--
-- Name: idx_vehicle_events_draft; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_events_draft ON public.vehicle_events USING btree (company_id, whatsapp_phone, created_at) WHERE (status = 'draft'::text);


--
-- Name: idx_vehicle_events_vehicle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_events_vehicle ON public.vehicle_events USING btree (vehicle_id, event_date);


--
-- Name: idx_vehicle_routes_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_routes_company ON public.vehicle_routes USING btree (company_id);


--
-- Name: idx_vehicle_trips_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_trips_company ON public.vehicle_trips USING btree (company_id);


--
-- Name: idx_vehicle_trips_vehicle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_trips_vehicle ON public.vehicle_trips USING btree (vehicle_id, trip_date, created_at);


--
-- Name: idx_vehicles_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicles_company ON public.vehicles USING btree (company_id);


--
-- Name: idx_visitor_chat_ip_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_visitor_chat_ip_time ON public.visitor_chat_messages USING btree (ip_hash, created_at DESC);


--
-- Name: idx_visitor_chat_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_visitor_chat_session ON public.visitor_chat_messages USING btree (session_id, created_at);


--
-- Name: idx_visitor_chat_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_visitor_chat_time ON public.visitor_chat_messages USING btree (created_at DESC);


--
-- Name: idx_visitor_leads_ip_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_visitor_leads_ip_time ON public.visitor_leads USING btree (ip_hash, created_at DESC);


--
-- Name: idx_visitor_leads_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_visitor_leads_time ON public.visitor_leads USING btree (created_at DESC);


--
-- Name: idx_whatsapp_conversation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_whatsapp_conversation ON public.whatsapp_messages USING btree (conversation_id);


--
-- Name: idx_whatsapp_messages_company_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_whatsapp_messages_company_id ON public.whatsapp_messages USING btree (company_id);


--
-- Name: idx_whatsapp_messages_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_whatsapp_messages_created_at ON public.whatsapp_messages USING btree (created_at DESC);


--
-- Name: idx_whatsapp_messages_direction; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_whatsapp_messages_direction ON public.whatsapp_messages USING btree (direction);


--
-- Name: idx_whatsapp_messages_from_number; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_whatsapp_messages_from_number ON public.whatsapp_messages USING btree (from_number);


--
-- Name: idx_zus_declarations_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_zus_declarations_company ON public.zus_declarations USING btree (company_id, period_year, period_month);


--
-- Name: idx_zus_declarations_list; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_zus_declarations_list ON public.zus_declarations USING btree (payroll_list_id);


--
-- Name: insurance_history_requests_employee_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX insurance_history_requests_employee_idx ON public.insurance_history_requests USING btree (employee_id);


--
-- Name: insurance_periods_employee_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX insurance_periods_employee_idx ON public.insurance_periods USING btree (employee_id);


--
-- Name: invoice_numbering_checks_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX invoice_numbering_checks_company_idx ON public.invoice_numbering_checks USING btree (company_id, checked_at DESC);


--
-- Name: ksef_credentials_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ksef_credentials_company_idx ON public.ksef_credentials USING btree (company_id) WHERE (revoked_at IS NULL);


--
-- Name: ksef_credentials_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ksef_credentials_user_idx ON public.ksef_credentials USING btree (user_id) WHERE (revoked_at IS NULL);


--
-- Name: ksef_imported_invoices_ai_category_queue_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ksef_imported_invoices_ai_category_queue_idx ON public.ksef_imported_invoices USING btree (company_id, issue_date DESC) WHERE ((subject_type = 'Subject2'::text) AND (category_id IS NULL) AND (category_ai_checked_at IS NULL));


--
-- Name: ksef_imported_invoices_company_sale_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ksef_imported_invoices_company_sale_date_idx ON public.ksef_imported_invoices USING btree (company_id, subject_type, sale_date);


--
-- Name: ksef_imported_invoices_photo_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ksef_imported_invoices_photo_idx ON public.ksef_imported_invoices USING btree (company_id) WHERE (origin = 'photo'::text);


--
-- Name: ksef_imported_invoices_rate_missing_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ksef_imported_invoices_rate_missing_idx ON public.ksef_imported_invoices USING btree (company_id, currency) WHERE ((exchange_rate IS NULL) AND (currency IS NOT NULL) AND (issue_date IS NOT NULL));


--
-- Name: ksef_imported_invoices_to_describe_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ksef_imported_invoices_to_describe_idx ON public.ksef_imported_invoices USING btree (company_id) WHERE (description_status = 'to_describe'::text);


--
-- Name: ksef_send_passes_company_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ksef_send_passes_company_user_idx ON public.ksef_send_passes USING btree (company_id, user_id, valid_until);


--
-- Name: ksef_xml_runs_started_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ksef_xml_runs_started_idx ON public.ksef_xml_runs USING btree (started_at DESC);


--
-- Name: mail_accounts_user_email_uidx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_accounts_user_email_uidx ON public.mail_accounts USING btree (user_id, lower(email));


--
-- Name: miska_chat_history_updated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX miska_chat_history_updated_idx ON public.miska_chat_history USING btree (updated_at);


--
-- Name: miska_conversations_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX miska_conversations_company_idx ON public.miska_conversations USING btree (company_id, created_at DESC);


--
-- Name: miska_conversations_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX miska_conversations_created_idx ON public.miska_conversations USING btree (created_at DESC);


--
-- Name: miska_document_decisions_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX miska_document_decisions_company_idx ON public.miska_document_decisions USING btree (company_id, created_at DESC);


--
-- Name: miska_knowledge_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX miska_knowledge_status_idx ON public.miska_knowledge USING btree (status, created_at DESC);


--
-- Name: miska_learning_events_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX miska_learning_events_company_idx ON public.miska_learning_events USING btree (company_id, created_at DESC);


--
-- Name: miska_learning_events_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX miska_learning_events_created_idx ON public.miska_learning_events USING btree (created_at DESC);


--
-- Name: miska_reminders_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX miska_reminders_due_idx ON public.miska_reminders USING btree (remind_at) WHERE (status = 'pending'::text);


--
-- Name: miska_reminders_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX miska_reminders_user_idx ON public.miska_reminders USING btree (user_id, status);


--
-- Name: offer_item_synonyms_product_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX offer_item_synonyms_product_idx ON public.offer_item_synonyms USING btree (product_id);


--
-- Name: office_commissions_source_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX office_commissions_source_uq ON public.office_commissions USING btree (source_invoice_id, reason);


--
-- Name: phone_claims_claimant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX phone_claims_claimant_idx ON public.phone_claims USING btree (claimant_user_id, created_at DESC);


--
-- Name: phone_claims_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX phone_claims_owner_idx ON public.phone_claims USING btree (owner_user_id, status, created_at DESC);


--
-- Name: phone_claims_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX phone_claims_phone_idx ON public.phone_claims USING btree (phone, status, created_at DESC);


--
-- Name: phone_verifications_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX phone_verifications_phone_idx ON public.phone_verifications USING btree (phone, code);


--
-- Name: phone_verifications_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX phone_verifications_user_idx ON public.phone_verifications USING btree (user_id, created_at DESC);


--
-- Name: pkd_checks_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pkd_checks_company_idx ON public.pkd_checks USING btree (company_id, checked_at DESC);


--
-- Name: planned_absences_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX planned_absences_company_idx ON public.planned_absences USING btree (company_id, date_to);


--
-- Name: privacy_consents_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX privacy_consents_user_idx ON public.privacy_consents USING btree (user_id);


--
-- Name: project_expenses_project_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_expenses_project_idx ON public.project_expenses USING btree (project_id, expense_date);


--
-- Name: protocol_project_requests_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX protocol_project_requests_company_idx ON public.protocol_project_requests USING btree (company_id, status);


--
-- Name: protocol_project_requests_writer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX protocol_project_requests_writer_idx ON public.protocol_project_requests USING btree (writer_id);


--
-- Name: protocol_writer_offers_from_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX protocol_writer_offers_from_idx ON public.protocol_writer_offers USING btree (from_company_id, created_at DESC);


--
-- Name: protocol_writer_projects_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX protocol_writer_projects_company_idx ON public.protocol_writer_projects USING btree (company_id);


--
-- Name: protocol_writers_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX protocol_writers_company_idx ON public.protocol_writers USING btree (company_id, status);


--
-- Name: protocol_writers_one_per_user; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX protocol_writers_one_per_user ON public.protocol_writers USING btree (company_id, user_id) WHERE ((user_id IS NOT NULL) AND (status <> 'revoked'::text));


--
-- Name: protocol_writers_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX protocol_writers_user_idx ON public.protocol_writers USING btree (user_id) WHERE (user_id IS NOT NULL);


--
-- Name: push_subscriptions_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX push_subscriptions_user ON public.push_subscriptions USING btree (user_id);


--
-- Name: record_comments_target_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX record_comments_target_idx ON public.record_comments USING btree (company_id, target_type, target_id) WHERE (deleted_at IS NULL);


--
-- Name: referral_codes_company_user_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX referral_codes_company_user_uq ON public.referral_codes USING btree (company_id, user_id) WHERE (company_id IS NOT NULL);


--
-- Name: referral_codes_private_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX referral_codes_private_uq ON public.referral_codes USING btree (user_id) WHERE (company_id IS NULL);


--
-- Name: referrals_company_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX referrals_company_uq ON public.referrals USING btree (referred_company_id) WHERE (referred_company_id IS NOT NULL);


--
-- Name: referrals_user_only_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX referrals_user_only_uq ON public.referrals USING btree (referred_user_id) WHERE ((referred_company_id IS NULL) AND (referred_user_id IS NOT NULL));


--
-- Name: sales_invoices_classification_pending_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sales_invoices_classification_pending_idx ON public.sales_invoices USING btree (company_id) WHERE ((status = 'draft'::text) AND (classification_requested_at IS NOT NULL));


--
-- Name: sales_invoices_oss_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sales_invoices_oss_idx ON public.sales_invoices USING btree (company_id, issue_date) WHERE (oss_country IS NOT NULL);


--
-- Name: site_protocols_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX site_protocols_company_idx ON public.site_protocols USING btree (company_id, protocol_date DESC);


--
-- Name: site_protocols_invoice_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX site_protocols_invoice_idx ON public.site_protocols USING btree (invoice_id) WHERE (invoice_id IS NOT NULL);


--
-- Name: site_protocols_project_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX site_protocols_project_idx ON public.site_protocols USING btree (project_id) WHERE (project_id IS NOT NULL);


--
-- Name: site_protocols_writer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX site_protocols_writer_idx ON public.site_protocols USING btree (writer_id);


--
-- Name: tire_appointments_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_appointments_company_idx ON public.tire_appointments USING btree (company_id, starts_at);


--
-- Name: tire_charges_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_charges_company_idx ON public.tire_charges USING btree (company_id, status, due_date);


--
-- Name: tire_charges_customer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_charges_customer_idx ON public.tire_charges USING btree (customer_id);


--
-- Name: tire_customers_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_customers_company_idx ON public.tire_customers USING btree (company_id, name);


--
-- Name: tire_customers_token_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tire_customers_token_idx ON public.tire_customers USING btree (booking_token);


--
-- Name: tire_events_customer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_events_customer_idx ON public.tire_events USING btree (customer_id, at DESC);


--
-- Name: tire_events_set_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_events_set_idx ON public.tire_events USING btree (set_id, at DESC);


--
-- Name: tire_intake_drafts_open_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_intake_drafts_open_idx ON public.tire_intake_drafts USING btree (company_id, status, created_at DESC);


--
-- Name: tire_locations_place_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tire_locations_place_idx ON public.tire_locations USING btree (company_id, sector, rack, shelf);


--
-- Name: tire_messages_dedupe_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tire_messages_dedupe_idx ON public.tire_messages USING btree (company_id, dedupe_key) WHERE (dedupe_key IS NOT NULL);


--
-- Name: tire_messages_pending_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_messages_pending_idx ON public.tire_messages USING btree (company_id, status, created_at DESC);


--
-- Name: tire_set_photos_set_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_set_photos_set_idx ON public.tire_set_photos USING btree (set_id, created_at);


--
-- Name: tire_sets_customer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_sets_customer_idx ON public.tire_sets USING btree (customer_id);


--
-- Name: tire_sets_number_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tire_sets_number_idx ON public.tire_sets USING btree (company_id, number);


--
-- Name: tire_sets_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_sets_status_idx ON public.tire_sets USING btree (company_id, status);


--
-- Name: tire_stays_set_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_stays_set_idx ON public.tire_stays USING btree (set_id, received_at DESC);


--
-- Name: tire_vehicles_customer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_vehicles_customer_idx ON public.tire_vehicles USING btree (customer_id);


--
-- Name: tire_vehicles_plate_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tire_vehicles_plate_idx ON public.tire_vehicles USING btree (company_id, plate);


--
-- Name: uq_archived_invoices_number; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_archived_invoices_number ON public.archived_invoices USING btree (company_id, kind, number, issue_date);


--
-- Name: uq_bank_transactions_dedupe; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_bank_transactions_dedupe ON public.bank_transactions USING btree (company_id, dedupe_key);


--
-- Name: uq_comm_ledger_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_comm_ledger_key ON public.comm_ledger USING btree (idempotency_key);


--
-- Name: uq_companies_invoice_inbox_token; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_companies_invoice_inbox_token ON public.companies USING btree (invoice_inbox_token) WHERE (invoice_inbox_token IS NOT NULL);


--
-- Name: uq_company_cash_entries_opening_live; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_company_cash_entries_opening_live ON public.company_cash_entries USING btree (company_id) WHERE ((kind = 'opening'::text) AND (deleted_at IS NULL));


--
-- Name: uq_company_cash_entries_ref_live; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_company_cash_entries_ref_live ON public.company_cash_entries USING btree (company_id, ref_type, ref_id) WHERE ((kind = ANY (ARRAY['include'::text, 'exclude'::text])) AND (deleted_at IS NULL));


--
-- Name: uq_company_doc_folders_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_company_doc_folders_name ON public.company_doc_folders USING btree (company_id, lower(btrim(name)));


--
-- Name: uq_customer_comm_provider_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_customer_comm_provider_ref ON public.customer_comm_channels USING btree (provider, provider_ref) WHERE ((provider_ref IS NOT NULL) AND (status <> 'off'::text));


--
-- Name: uq_customer_comm_sender_number; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_customer_comm_sender_number ON public.customer_comm_channels USING btree (channel, sender_number) WHERE ((sender_number IS NOT NULL) AND (status <> 'off'::text) AND (mode <> 'manual'::text));


--
-- Name: uq_customer_messages_dedupe; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_customer_messages_dedupe ON public.customer_messages USING btree (company_id, dedupe_key) WHERE (dedupe_key IS NOT NULL);


--
-- Name: uq_customer_messages_inbound; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_customer_messages_inbound ON public.customer_messages USING btree (company_id, provider_message_id) WHERE ((direction = 'in'::text) AND (provider_message_id IS NOT NULL));


--
-- Name: uq_gl_entries_no; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_gl_entries_no ON public.gl_entries USING btree (company_id, year, entry_no) WHERE (entry_no IS NOT NULL);


--
-- Name: uq_gl_entries_source; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_gl_entries_source ON public.gl_entries USING btree (company_id, source_key) WHERE (source_key IS NOT NULL);


--
-- Name: uq_hr_contract_register_number; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_hr_contract_register_number ON public.hr_contract_register USING btree (company_id, number) WHERE ((doc_type = 'contract'::text) AND (number IS NOT NULL));


--
-- Name: uq_hr_sign_reminders_auto_day; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_hr_sign_reminders_auto_day ON public.hr_contract_sign_reminders USING btree (worker_id, sent_on) WHERE (kind = 'auto'::text);


--
-- Name: uq_invoice_categories_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_invoice_categories_name ON public.invoice_categories USING btree (company_id, lower(btrim(name)));


--
-- Name: uq_invoice_contractors_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_invoice_contractors_name ON public.invoice_contractors USING btree (company_id, lower(name)) WHERE (nip IS NULL);


--
-- Name: uq_invoice_contractors_nip; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_invoice_contractors_nip ON public.invoice_contractors USING btree (company_id, nip) WHERE (nip IS NOT NULL);


--
-- Name: uq_invoice_scopes_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_invoice_scopes_name ON public.invoice_scopes USING btree (company_id, lower(btrim(name)));


--
-- Name: uq_invoice_stores_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_invoice_stores_name ON public.invoice_stores USING btree (company_id, lower(btrim(name)));


--
-- Name: uq_personal_access_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_personal_access_active ON public.personal_access_grants USING btree (owner_user_id, lower(advisor_email)) WHERE (status = 'active'::text);


--
-- Name: uq_product_departments_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_product_departments_name ON public.product_departments USING btree (company_id, lower(name));


--
-- Name: uq_project_budget_assignments; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_project_budget_assignments ON public.project_budget_assignments USING btree (project_id, cost_key);


--
-- Name: uq_sales_invoices_ksef_number; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sales_invoices_ksef_number ON public.sales_invoices USING btree (ksef_number) WHERE (ksef_number IS NOT NULL);


--
-- Name: uq_sales_invoices_number; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sales_invoices_number ON public.sales_invoices USING btree (company_id, number) WHERE ((number IS NOT NULL) AND (status <> 'cancelled'::text));


--
-- Name: uq_sales_invoices_share_token; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sales_invoices_share_token ON public.sales_invoices USING btree (share_token) WHERE (share_token IS NOT NULL);


--
-- Name: uq_sales_offers_number; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sales_offers_number ON public.sales_offers USING btree (company_id, doc_kind, number_year, number_seq);


--
-- Name: uq_shop_connections_account; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_shop_connections_account ON public.shop_connections USING btree (company_id, platform, COALESCE(external_account_id, ''::text));


--
-- Name: uq_shop_ops_dedupe; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_shop_ops_dedupe ON public.shop_settlement_ops USING btree (company_id, dedupe_key);


--
-- Name: uq_shop_orders_external; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_shop_orders_external ON public.shop_orders USING btree (company_id, platform, external_id);


--
-- Name: uq_site_workers_company_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_site_workers_company_phone ON public.site_workers USING btree (company_id, phone) WHERE active;


--
-- Name: uq_supplier_prepaid_nip; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_supplier_prepaid_nip ON public.supplier_prepaid_accounts USING btree (company_id, seller_nip) WHERE (seller_nip IS NOT NULL);


--
-- Name: uq_tax_advisors_email; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_tax_advisors_email ON public.tax_advisors USING btree (lower(email));


--
-- Name: uq_vehicles_registration; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_vehicles_registration ON public.vehicles USING btree (company_id, upper(regexp_replace(registration, '[^A-Za-z0-9]'::text, ''::text, 'g'::text)));


--
-- Name: uq_warehouse_moves_sale_line; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_warehouse_moves_sale_line ON public.warehouse_moves USING btree (company_id, sale_ref, line_no) WHERE (sale_ref IS NOT NULL);


--
-- Name: user_action_daily_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_action_daily_day ON public.user_action_daily USING btree (day);


--
-- Name: user_action_daily_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_action_daily_key ON public.user_action_daily USING btree (day, user_id, COALESCE(company_id, ''::text), path, action);


--
-- Name: user_activity_daily_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_activity_daily_company ON public.user_activity_daily USING btree (company_id, day);


--
-- Name: user_activity_daily_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_activity_daily_day ON public.user_activity_daily USING btree (day);


--
-- Name: user_activity_daily_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_activity_daily_key ON public.user_activity_daily USING btree (day, user_id, COALESCE(company_id, ''::text), path, tab);


--
-- Name: user_error_events_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_error_events_company ON public.user_error_events USING btree (company_id, created_at DESC);


--
-- Name: user_error_events_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_error_events_created ON public.user_error_events USING btree (created_at DESC);


--
-- Name: users_single_super_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_single_super_admin ON public.users USING btree (role) WHERE (role = 'super_admin'::text);


--
-- Name: value_survey_completed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX value_survey_completed ON public.value_survey USING btree (completed_at);


--
-- Name: voice_messages_company_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX voice_messages_company_created_idx ON public.voice_messages USING btree (company_id, created_at DESC);


--
-- Name: voice_messages_expires_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX voice_messages_expires_idx ON public.voice_messages USING btree (expires_at) WHERE (storage_path IS NOT NULL);


--
-- Name: voice_messages_phone_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX voice_messages_phone_created_idx ON public.voice_messages USING btree (phone, created_at DESC);


--
-- Name: voice_messages_user_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX voice_messages_user_created_idx ON public.voice_messages USING btree (user_id, created_at DESC);


--
-- Name: warehouse_item_aliases_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX warehouse_item_aliases_item_idx ON public.warehouse_item_aliases USING btree (item_id);


--
-- Name: warehouse_moves_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX warehouse_moves_company_idx ON public.warehouse_moves USING btree (company_id, move_date);


--
-- Name: warehouse_moves_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX warehouse_moves_expiry_idx ON public.warehouse_moves USING btree (company_id, expiry_date) WHERE (expiry_date IS NOT NULL);


--
-- Name: warehouse_moves_invoice_line_kind_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX warehouse_moves_invoice_line_kind_key ON public.warehouse_moves USING btree (ksef_invoice_id, line_no, kind, auto);


--
-- Name: warehouse_moves_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX warehouse_moves_item_idx ON public.warehouse_moves USING btree (item_id);


--
-- Name: warehouse_moves_losses_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX warehouse_moves_losses_idx ON public.warehouse_moves USING btree (company_id, move_date) WHERE (loss_reason IS NOT NULL);


--
-- Name: warehouse_moves_project_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX warehouse_moves_project_idx ON public.warehouse_moves USING btree (project_id);


--
-- Name: warehouse_scans_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX warehouse_scans_company_idx ON public.warehouse_scans USING btree (company_id);


--
-- Name: warehouse_stocktakes_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX warehouse_stocktakes_company_idx ON public.warehouse_stocktakes USING btree (company_id, stocktake_date);


--
-- Name: whatsapp_messages_company_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX whatsapp_messages_company_created_idx ON public.whatsapp_messages USING btree (company_id, created_at);


--
-- Name: whatsapp_messages_no_conv_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX whatsapp_messages_no_conv_idx ON public.whatsapp_messages USING btree (created_at) WHERE (conversation_id IS NULL);


--
-- Name: whatsapp_pending_invoices_open_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX whatsapp_pending_invoices_open_idx ON public.whatsapp_pending_invoices USING btree (user_id, created_at DESC) WHERE (status = 'pending'::text);


--
-- Name: work_protocols_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX work_protocols_company_idx ON public.work_protocols USING btree (company_id, work_date DESC);


--
-- Name: work_protocols_offer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX work_protocols_offer_idx ON public.work_protocols USING btree (offer_id);


--
-- Name: zus_balances_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX zus_balances_company_idx ON public.zus_balances USING btree (company_id, as_of DESC, created_at DESC);


--
-- Name: ksef_imported_invoices ksef_imported_invoices_miska_learning; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ksef_imported_invoices_miska_learning BEFORE INSERT OR UPDATE OF category_id, category_ai, category_source ON public.ksef_imported_invoices FOR EACH ROW EXECUTE FUNCTION public.miska_learning_category();


--
-- Name: users misk_users_phone_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER misk_users_phone_guard BEFORE INSERT OR UPDATE OF phone, is_demo, role ON public.users FOR EACH ROW EXECUTE FUNCTION public.misk_users_phone_guard();


--
-- Name: ksef_imported_invoices trg_ksef_invoice_default_store; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ksef_invoice_default_store BEFORE INSERT ON public.ksef_imported_invoices FOR EACH ROW EXECUTE FUNCTION public.ksef_invoice_default_store();


--
-- Name: ksef_imported_invoices trg_ksef_invoice_sale_date; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ksef_invoice_sale_date BEFORE INSERT OR UPDATE OF xml_content, issue_date ON public.ksef_imported_invoices FOR EACH ROW EXECUTE FUNCTION public.ksef_invoice_set_sale_date();


--
-- Name: absences trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.absences FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: accounting_notes trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.accounting_notes FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: archived_invoices trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.archived_invoices FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: attendance_worker_documents trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.attendance_worker_documents FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: attendance_workers trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.attendance_workers FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: bank_transactions trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.bank_transactions FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: booking_appointments trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.booking_appointments FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: booking_services trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.booking_services FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: business_trips trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.business_trips FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: companies trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.companies FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: company_bank_accounts trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.company_bank_accounts FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: company_cash_entries trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.company_cash_entries FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: company_contracts trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.company_contracts FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: company_doc_folders trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.company_doc_folders FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: company_financing trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.company_financing FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: company_invitations trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.company_invitations FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: company_stamps trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.company_stamps FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: company_users trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.company_users FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: contractor_payment_terms trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.contractor_payment_terms FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: costing_materials trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.costing_materials FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: documents trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: employees trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.employees FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: hr_contract_register trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.hr_contract_register FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: hr_contract_templates trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.hr_contract_templates FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: insurance_policies trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.insurance_policies FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: invoice_categories trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.invoice_categories FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: invoice_contractors trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.invoice_contractors FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: invoice_line_allocations trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.invoice_line_allocations FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: invoice_products trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.invoice_products FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: ksef_imported_invoices trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.ksef_imported_invoices FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: leases trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.leases FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: payroll_lists trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.payroll_lists FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: project_budget_lines trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.project_budget_lines FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: project_contracts trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.project_contracts FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: project_expenses trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.project_expenses FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: projects trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: purchase_invoice_payments trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.purchase_invoice_payments FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: purchase_notices trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.purchase_notices FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: record_comments trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.record_comments FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: recurring_invoices trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.recurring_invoices FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: sales_invoice_items trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.sales_invoice_items FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: sales_invoice_payments trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.sales_invoice_payments FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: sales_invoices trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.sales_invoices FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: sales_offers trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.sales_offers FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: site_protocols trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.site_protocols FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: site_workers trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.site_workers FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: supplier_prepaid_accounts trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.supplier_prepaid_accounts FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: tax_obligations trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.tax_obligations FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: tire_customers trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.tire_customers FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: tire_sets trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.tire_sets FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: tire_stays trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.tire_stays FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: vehicle_trips trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.vehicle_trips FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: vehicles trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.vehicles FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: warehouse_items trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.warehouse_items FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: work_protocols trg_misk_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_misk_activity AFTER INSERT OR DELETE OR UPDATE ON public.work_protocols FOR EACH ROW EXECUTE FUNCTION public.misk_activity_capture();


--
-- Name: ksef_imported_invoices trg_private_purchase_not_booked; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_private_purchase_not_booked BEFORE INSERT OR UPDATE ON public.ksef_imported_invoices FOR EACH ROW EXECUTE FUNCTION public.misk_private_purchase_not_booked();


--
-- Name: system_settings trigger_system_settings_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_system_settings_updated_at BEFORE UPDATE ON public.system_settings FOR EACH ROW EXECUTE FUNCTION public.update_system_settings_updated_at();


--
-- Name: whatsapp_messages update_whatsapp_messages_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_whatsapp_messages_updated_at BEFORE UPDATE ON public.whatsapp_messages FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: documents whatsapp_pending_cleanup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER whatsapp_pending_cleanup AFTER DELETE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.whatsapp_pending_cleanup_document();


--
-- Name: sales_invoices whatsapp_pending_cleanup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER whatsapp_pending_cleanup AFTER DELETE ON public.sales_invoices FOR EACH ROW EXECUTE FUNCTION public.whatsapp_pending_cleanup_sales_invoice();


--
-- Name: absences absences_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.absences
    ADD CONSTRAINT absences_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: absences absences_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.absences
    ADD CONSTRAINT absences_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;


--
-- Name: accountant_referral_codes accountant_referral_codes_accountant_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accountant_referral_codes
    ADD CONSTRAINT accountant_referral_codes_accountant_user_id_fkey FOREIGN KEY (accountant_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: accounting_notes accounting_notes_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_notes
    ADD CONSTRAINT accounting_notes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: accounting_profiles accounting_profiles_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_profiles
    ADD CONSTRAINT accounting_profiles_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: ai_answer_reviews ai_answer_reviews_answer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_answer_reviews
    ADD CONSTRAINT ai_answer_reviews_answer_id_fkey FOREIGN KEY (answer_id) REFERENCES public.ai_assistant_answers(id) ON DELETE CASCADE;


--
-- Name: ai_assistant_answers ai_assistant_answers_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_assistant_answers
    ADD CONSTRAINT ai_assistant_answers_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: ai_assistant_answers ai_assistant_answers_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_assistant_answers
    ADD CONSTRAINT ai_assistant_answers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: ai_assistant_usage ai_assistant_usage_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_assistant_usage
    ADD CONSTRAINT ai_assistant_usage_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: ai_assistant_usage ai_assistant_usage_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_assistant_usage
    ADD CONSTRAINT ai_assistant_usage_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: aml_client_cards aml_client_cards_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_client_cards
    ADD CONSTRAINT aml_client_cards_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: aml_persons aml_persons_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_persons
    ADD CONSTRAINT aml_persons_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: aml_reports aml_reports_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_reports
    ADD CONSTRAINT aml_reports_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: aml_tx_reviews aml_tx_reviews_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aml_tx_reviews
    ADD CONSTRAINT aml_tx_reviews_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: attendance_months attendance_months_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_months
    ADD CONSTRAINT attendance_months_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: attendance_worker_documents attendance_worker_documents_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_worker_documents
    ADD CONSTRAINT attendance_worker_documents_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: attendance_worker_documents attendance_worker_documents_replaced_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_worker_documents
    ADD CONSTRAINT attendance_worker_documents_replaced_by_fkey FOREIGN KEY (replaced_by) REFERENCES public.attendance_worker_documents(id) ON DELETE SET NULL;


--
-- Name: attendance_worker_documents attendance_worker_documents_signed_from_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_worker_documents
    ADD CONSTRAINT attendance_worker_documents_signed_from_id_fkey FOREIGN KEY (signed_from_id) REFERENCES public.attendance_worker_documents(id) ON DELETE SET NULL;


--
-- Name: attendance_worker_documents attendance_worker_documents_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_worker_documents
    ADD CONSTRAINT attendance_worker_documents_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.attendance_workers(id) ON DELETE CASCADE;


--
-- Name: attendance_workers attendance_workers_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_workers
    ADD CONSTRAINT attendance_workers_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: authority_inspections authority_inspections_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.authority_inspections
    ADD CONSTRAINT authority_inspections_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: authority_inspections authority_inspections_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.authority_inspections
    ADD CONSTRAINT authority_inspections_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: authority_inspections authority_inspections_notice_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.authority_inspections
    ADD CONSTRAINT authority_inspections_notice_document_id_fkey FOREIGN KEY (notice_document_id) REFERENCES public.documents(id) ON DELETE SET NULL;


--
-- Name: bank_imports bank_imports_bank_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_imports
    ADD CONSTRAINT bank_imports_bank_account_id_fkey FOREIGN KEY (bank_account_id) REFERENCES public.company_bank_accounts(id) ON DELETE SET NULL;


--
-- Name: bank_imports bank_imports_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_imports
    ADD CONSTRAINT bank_imports_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: bank_transactions bank_transactions_bank_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_transactions
    ADD CONSTRAINT bank_transactions_bank_account_id_fkey FOREIGN KEY (bank_account_id) REFERENCES public.company_bank_accounts(id) ON DELETE SET NULL;


--
-- Name: bank_transactions bank_transactions_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_transactions
    ADD CONSTRAINT bank_transactions_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: bank_transactions bank_transactions_counter_account_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_transactions
    ADD CONSTRAINT bank_transactions_counter_account_fk FOREIGN KEY (counter_account_id) REFERENCES public.company_bank_accounts(id) ON DELETE SET NULL;


--
-- Name: bank_transactions bank_transactions_financing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_transactions
    ADD CONSTRAINT bank_transactions_financing_id_fkey FOREIGN KEY (financing_id) REFERENCES public.company_financing(id) ON DELETE SET NULL;


--
-- Name: bank_transactions bank_transactions_import_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_transactions
    ADD CONSTRAINT bank_transactions_import_id_fkey FOREIGN KEY (import_id) REFERENCES public.bank_imports(id) ON DELETE SET NULL;


--
-- Name: bank_transactions bank_transactions_paired_tx_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_transactions
    ADD CONSTRAINT bank_transactions_paired_tx_fk FOREIGN KEY (paired_tx_id) REFERENCES public.bank_transactions(id) ON DELETE SET NULL;


--
-- Name: bank_transactions bank_transactions_prepaid_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_transactions
    ADD CONSTRAINT bank_transactions_prepaid_account_id_fkey FOREIGN KEY (prepaid_account_id) REFERENCES public.supplier_prepaid_accounts(id) ON DELETE SET NULL;


--
-- Name: booking_appointments booking_appointments_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_appointments
    ADD CONSTRAINT booking_appointments_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: booking_appointments booking_appointments_resource_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_appointments
    ADD CONSTRAINT booking_appointments_resource_id_fkey FOREIGN KEY (resource_id) REFERENCES public.booking_resources(id) ON DELETE SET NULL;


--
-- Name: booking_appointments booking_appointments_service_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_appointments
    ADD CONSTRAINT booking_appointments_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.booking_services(id) ON DELETE SET NULL;


--
-- Name: booking_messages booking_messages_appointment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_messages
    ADD CONSTRAINT booking_messages_appointment_id_fkey FOREIGN KEY (appointment_id) REFERENCES public.booking_appointments(id) ON DELETE CASCADE;


--
-- Name: booking_messages booking_messages_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_messages
    ADD CONSTRAINT booking_messages_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: booking_messages booking_messages_offer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_messages
    ADD CONSTRAINT booking_messages_offer_id_fkey FOREIGN KEY (offer_id) REFERENCES public.booking_offers(id) ON DELETE CASCADE;


--
-- Name: booking_offers booking_offers_appointment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_offers
    ADD CONSTRAINT booking_offers_appointment_id_fkey FOREIGN KEY (appointment_id) REFERENCES public.booking_appointments(id) ON DELETE SET NULL;


--
-- Name: booking_offers booking_offers_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_offers
    ADD CONSTRAINT booking_offers_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: booking_offers booking_offers_reschedule_of_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_offers
    ADD CONSTRAINT booking_offers_reschedule_of_fkey FOREIGN KEY (reschedule_of) REFERENCES public.booking_appointments(id) ON DELETE SET NULL;


--
-- Name: booking_offers booking_offers_resource_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_offers
    ADD CONSTRAINT booking_offers_resource_id_fkey FOREIGN KEY (resource_id) REFERENCES public.booking_resources(id) ON DELETE SET NULL;


--
-- Name: booking_offers booking_offers_service_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_offers
    ADD CONSTRAINT booking_offers_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.booking_services(id) ON DELETE SET NULL;


--
-- Name: booking_resources booking_resources_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_resources
    ADD CONSTRAINT booking_resources_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: booking_services booking_services_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_services
    ADD CONSTRAINT booking_services_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: booking_settings booking_settings_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_settings
    ADD CONSTRAINT booking_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: booking_waitlist booking_waitlist_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_waitlist
    ADD CONSTRAINT booking_waitlist_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: booking_waitlist booking_waitlist_resource_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_waitlist
    ADD CONSTRAINT booking_waitlist_resource_id_fkey FOREIGN KEY (resource_id) REFERENCES public.booking_resources(id) ON DELETE SET NULL;


--
-- Name: booking_waitlist booking_waitlist_service_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_waitlist
    ADD CONSTRAINT booking_waitlist_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.booking_services(id) ON DELETE SET NULL;


--
-- Name: business_trip_items business_trip_items_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trip_items
    ADD CONSTRAINT business_trip_items_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: business_trip_items business_trip_items_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trip_items
    ADD CONSTRAINT business_trip_items_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;


--
-- Name: business_trip_items business_trip_items_purchase_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trip_items
    ADD CONSTRAINT business_trip_items_purchase_id_fkey FOREIGN KEY (purchase_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;


--
-- Name: business_trip_items business_trip_items_trip_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trip_items
    ADD CONSTRAINT business_trip_items_trip_id_fkey FOREIGN KEY (trip_id) REFERENCES public.business_trips(id) ON DELETE CASCADE;


--
-- Name: business_trips business_trips_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trips
    ADD CONSTRAINT business_trips_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: business_trips business_trips_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trips
    ADD CONSTRAINT business_trips_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE SET NULL;


--
-- Name: business_trips business_trips_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trips
    ADD CONSTRAINT business_trips_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.attendance_workers(id) ON DELETE SET NULL;


--
-- Name: calendar_connections calendar_connections_booking_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_connections
    ADD CONSTRAINT calendar_connections_booking_company_id_fkey FOREIGN KEY (booking_company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: calendar_connections calendar_connections_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_connections
    ADD CONSTRAINT calendar_connections_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: calendar_imported_events calendar_imported_events_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_imported_events
    ADD CONSTRAINT calendar_imported_events_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.calendar_connections(id) ON DELETE CASCADE;


--
-- Name: calendar_task_done calendar_task_done_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_task_done
    ADD CONSTRAINT calendar_task_done_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: cash_register_reports cash_register_reports_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cash_register_reports
    ADD CONSTRAINT cash_register_reports_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: cash_register_reports cash_register_reports_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cash_register_reports
    ADD CONSTRAINT cash_register_reports_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE SET NULL;


--
-- Name: checklist_items checklist_items_checklist_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checklist_items
    ADD CONSTRAINT checklist_items_checklist_id_fkey FOREIGN KEY (checklist_id) REFERENCES public.monthly_checklists(id) ON DELETE CASCADE;


--
-- Name: cit_adjustments cit_adjustments_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cit_adjustments
    ADD CONSTRAINT cit_adjustments_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: cit_settings cit_settings_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cit_settings
    ADD CONSTRAINT cit_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: client_notifications client_notifications_notification_history_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_notifications
    ADD CONSTRAINT client_notifications_notification_history_id_fkey FOREIGN KEY (notification_history_id) REFERENCES public.notification_history(id);


--
-- Name: comm_company_packages comm_company_packages_package_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comm_company_packages
    ADD CONSTRAINT comm_company_packages_package_id_fkey FOREIGN KEY (package_id) REFERENCES public.comm_packages(id) ON DELETE SET NULL;


--
-- Name: comm_topup_requests comm_topup_requests_package_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comm_topup_requests
    ADD CONSTRAINT comm_topup_requests_package_id_fkey FOREIGN KEY (package_id) REFERENCES public.comm_packages(id) ON DELETE SET NULL;


--
-- Name: comm_wallets comm_wallets_plan_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comm_wallets
    ADD CONSTRAINT comm_wallets_plan_code_fkey FOREIGN KEY (plan_code) REFERENCES public.comm_plans(code);


--
-- Name: company_access_events company_access_events_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_access_events
    ADD CONSTRAINT company_access_events_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_bank_accounts company_bank_accounts_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_bank_accounts
    ADD CONSTRAINT company_bank_accounts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_cash_entries company_cash_entries_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_cash_entries
    ADD CONSTRAINT company_cash_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_contracts company_contracts_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_contracts
    ADD CONSTRAINT company_contracts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_contracts company_contracts_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_contracts
    ADD CONSTRAINT company_contracts_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: company_custom_roles company_custom_roles_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_custom_roles
    ADD CONSTRAINT company_custom_roles_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_doc_folders company_doc_folders_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_doc_folders
    ADD CONSTRAINT company_doc_folders_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_financing company_financing_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_financing
    ADD CONSTRAINT company_financing_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_financing_files company_financing_files_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_financing_files
    ADD CONSTRAINT company_financing_files_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_financing_files company_financing_files_financing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_financing_files
    ADD CONSTRAINT company_financing_files_financing_id_fkey FOREIGN KEY (financing_id) REFERENCES public.company_financing(id) ON DELETE CASCADE;


--
-- Name: company_grants company_grants_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_grants
    ADD CONSTRAINT company_grants_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_grants company_grants_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_grants
    ADD CONSTRAINT company_grants_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: company_invitations company_invitations_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_invitations
    ADD CONSTRAINT company_invitations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_invitations company_invitations_custom_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_invitations
    ADD CONSTRAINT company_invitations_custom_role_id_fkey FOREIGN KEY (custom_role_id) REFERENCES public.company_custom_roles(id) ON DELETE SET NULL;


--
-- Name: company_invitations company_invitations_shared_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_invitations
    ADD CONSTRAINT company_invitations_shared_by_fkey FOREIGN KEY (shared_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: company_invitations company_invitations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_invitations
    ADD CONSTRAINT company_invitations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: company_licenses company_licenses_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_licenses
    ADD CONSTRAINT company_licenses_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_licenses company_licenses_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_licenses
    ADD CONSTRAINT company_licenses_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: company_licenses company_licenses_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_licenses
    ADD CONSTRAINT company_licenses_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE SET NULL;


--
-- Name: company_onboarding company_onboarding_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_onboarding
    ADD CONSTRAINT company_onboarding_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_stamp_uses company_stamp_uses_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_stamp_uses
    ADD CONSTRAINT company_stamp_uses_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_stamps company_stamps_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_stamps
    ADD CONSTRAINT company_stamps_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_users company_users_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_users
    ADD CONSTRAINT company_users_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: company_users company_users_custom_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_users
    ADD CONSTRAINT company_users_custom_role_id_fkey FOREIGN KEY (custom_role_id) REFERENCES public.company_custom_roles(id) ON DELETE SET NULL;


--
-- Name: company_users company_users_shared_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_users
    ADD CONSTRAINT company_users_shared_by_fkey FOREIGN KEY (shared_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: company_users company_users_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_users
    ADD CONSTRAINT company_users_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: costing_kit_items costing_kit_items_kit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_kit_items
    ADD CONSTRAINT costing_kit_items_kit_id_fkey FOREIGN KEY (kit_id) REFERENCES public.costing_kits(id) ON DELETE CASCADE;


--
-- Name: costing_kit_items costing_kit_items_material_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_kit_items
    ADD CONSTRAINT costing_kit_items_material_id_fkey FOREIGN KEY (material_id) REFERENCES public.costing_materials(id) ON DELETE CASCADE;


--
-- Name: costing_kits costing_kits_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_kits
    ADD CONSTRAINT costing_kits_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: costing_material_purchases costing_material_purchases_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_material_purchases
    ADD CONSTRAINT costing_material_purchases_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: costing_materials costing_materials_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_materials
    ADD CONSTRAINT costing_materials_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: costing_purchase_links costing_purchase_links_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_purchase_links
    ADD CONSTRAINT costing_purchase_links_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: costing_purchase_links costing_purchase_links_material_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_purchase_links
    ADD CONSTRAINT costing_purchase_links_material_id_fkey FOREIGN KEY (material_id) REFERENCES public.costing_materials(id) ON DELETE CASCADE;


--
-- Name: costing_purchase_scans costing_purchase_scans_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.costing_purchase_scans
    ADD CONSTRAINT costing_purchase_scans_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: demo_leads demo_leads_source_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.demo_leads
    ADD CONSTRAINT demo_leads_source_user_id_fkey FOREIGN KEY (source_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: demo_leads demo_leads_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.demo_leads
    ADD CONSTRAINT demo_leads_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: document_handovers document_handovers_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_handovers
    ADD CONSTRAINT document_handovers_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: document_status_history document_status_history_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_status_history
    ADD CONSTRAINT document_status_history_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;


--
-- Name: document_status_history document_status_history_ksef_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_status_history
    ADD CONSTRAINT document_status_history_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;


--
-- Name: documents documents_bank_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_bank_transaction_id_fkey FOREIGN KEY (bank_transaction_id) REFERENCES public.bank_transactions(id) ON DELETE SET NULL;


--
-- Name: documents documents_company_contract_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_company_contract_id_fkey FOREIGN KEY (company_contract_id) REFERENCES public.company_contracts(id) ON DELETE SET NULL;


--
-- Name: documents documents_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: documents documents_duplicate_of_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_duplicate_of_fkey FOREIGN KEY (duplicate_of) REFERENCES public.documents(id) ON DELETE SET NULL;


--
-- Name: documents documents_insurance_policy_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_insurance_policy_id_fkey FOREIGN KEY (insurance_policy_id) REFERENCES public.insurance_policies(id) ON DELETE SET NULL;


--
-- Name: documents documents_ksef_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL;


--
-- Name: documents documents_lease_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_lease_id_fkey FOREIGN KEY (lease_id) REFERENCES public.leases(id) ON DELETE SET NULL;


--
-- Name: documents documents_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: documents documents_sales_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_sales_invoice_id_fkey FOREIGN KEY (sales_invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;


--
-- Name: documents documents_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE SET NULL;


--
-- Name: email_inbound_blocked email_inbound_blocked_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_inbound_blocked
    ADD CONSTRAINT email_inbound_blocked_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: email_signatures email_signatures_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_signatures
    ADD CONSTRAINT email_signatures_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: email_signatures email_signatures_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_signatures
    ADD CONSTRAINT email_signatures_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: employees employees_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: employment_contracts employment_contracts_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_contracts
    ADD CONSTRAINT employment_contracts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: employment_contracts employment_contracts_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employment_contracts
    ADD CONSTRAINT employment_contracts_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;


--
-- Name: equipment_inspections equipment_inspections_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipment_inspections
    ADD CONSTRAINT equipment_inspections_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: equipment_inspections equipment_inspections_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipment_inspections
    ADD CONSTRAINT equipment_inspections_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: equipment_inspections equipment_inspections_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipment_inspections
    ADD CONSTRAINT equipment_inspections_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE SET NULL;


--
-- Name: expense_refund_payees expense_refund_payees_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_refund_payees
    ADD CONSTRAINT expense_refund_payees_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: fixed_asset_changes fixed_asset_changes_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fixed_asset_changes
    ADD CONSTRAINT fixed_asset_changes_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.fixed_assets(id) ON DELETE CASCADE;


--
-- Name: fixed_asset_changes fixed_asset_changes_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fixed_asset_changes
    ADD CONSTRAINT fixed_asset_changes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: fixed_asset_skips fixed_asset_skips_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fixed_asset_skips
    ADD CONSTRAINT fixed_asset_skips_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: fixed_asset_skips fixed_asset_skips_ksef_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fixed_asset_skips
    ADD CONSTRAINT fixed_asset_skips_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;


--
-- Name: fixed_assets fixed_assets_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fixed_assets
    ADD CONSTRAINT fixed_assets_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: fixed_assets fixed_assets_ksef_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fixed_assets
    ADD CONSTRAINT fixed_assets_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL;


--
-- Name: gl_accounts gl_accounts_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_accounts
    ADD CONSTRAINT gl_accounts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: gl_entries gl_entries_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_entries
    ADD CONSTRAINT gl_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: gl_fiscal_years gl_fiscal_years_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_fiscal_years
    ADD CONSTRAINT gl_fiscal_years_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: gl_jpk_settings gl_jpk_settings_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_jpk_settings
    ADD CONSTRAINT gl_jpk_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: gl_lines gl_lines_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_lines
    ADD CONSTRAINT gl_lines_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: gl_lines gl_lines_entry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gl_lines
    ADD CONSTRAINT gl_lines_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES public.gl_entries(id) ON DELETE CASCADE;


--
-- Name: hr_alerts hr_alerts_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_alerts
    ADD CONSTRAINT hr_alerts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: hr_alerts hr_alerts_contract_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_alerts
    ADD CONSTRAINT hr_alerts_contract_id_fkey FOREIGN KEY (contract_id) REFERENCES public.employment_contracts(id) ON DELETE CASCADE;


--
-- Name: hr_alerts hr_alerts_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_alerts
    ADD CONSTRAINT hr_alerts_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;


--
-- Name: hr_contract_register hr_contract_register_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_contract_register
    ADD CONSTRAINT hr_contract_register_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: hr_contract_register hr_contract_register_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_contract_register
    ADD CONSTRAINT hr_contract_register_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.hr_contract_register(id) ON DELETE CASCADE;


--
-- Name: hr_contract_register hr_contract_register_pdf_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_contract_register
    ADD CONSTRAINT hr_contract_register_pdf_document_id_fkey FOREIGN KEY (pdf_document_id) REFERENCES public.attendance_worker_documents(id) ON DELETE SET NULL;


--
-- Name: hr_contract_register hr_contract_register_scan_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_contract_register
    ADD CONSTRAINT hr_contract_register_scan_document_id_fkey FOREIGN KEY (scan_document_id) REFERENCES public.attendance_worker_documents(id) ON DELETE SET NULL;


--
-- Name: hr_contract_register hr_contract_register_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_contract_register
    ADD CONSTRAINT hr_contract_register_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.attendance_workers(id) ON DELETE CASCADE;


--
-- Name: hr_contract_sign_reminders hr_contract_sign_reminders_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_contract_sign_reminders
    ADD CONSTRAINT hr_contract_sign_reminders_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: hr_contract_sign_reminders hr_contract_sign_reminders_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_contract_sign_reminders
    ADD CONSTRAINT hr_contract_sign_reminders_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.attendance_workers(id) ON DELETE CASCADE;


--
-- Name: hr_contract_templates hr_contract_templates_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_contract_templates
    ADD CONSTRAINT hr_contract_templates_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: hr_documents hr_documents_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_documents
    ADD CONSTRAINT hr_documents_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: hr_documents hr_documents_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_documents
    ADD CONSTRAINT hr_documents_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE SET NULL;


--
-- Name: hr_payroll_recon_imports hr_payroll_recon_imports_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_payroll_recon_imports
    ADD CONSTRAINT hr_payroll_recon_imports_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: hr_payroll_recon_marks hr_payroll_recon_marks_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_payroll_recon_marks
    ADD CONSTRAINT hr_payroll_recon_marks_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: hr_postings hr_postings_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_postings
    ADD CONSTRAINT hr_postings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: hr_postings hr_postings_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_postings
    ADD CONSTRAINT hr_postings_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: hr_postings hr_postings_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_postings
    ADD CONSTRAINT hr_postings_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.attendance_workers(id) ON DELETE SET NULL;


--
-- Name: hr_required_documents hr_required_documents_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_required_documents
    ADD CONSTRAINT hr_required_documents_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: hr_timesheet_events hr_timesheet_events_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_timesheet_events
    ADD CONSTRAINT hr_timesheet_events_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: hr_timesheet_events hr_timesheet_events_timesheet_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_timesheet_events
    ADD CONSTRAINT hr_timesheet_events_timesheet_id_fkey FOREIGN KEY (timesheet_id) REFERENCES public.hr_timesheets(id) ON DELETE CASCADE;


--
-- Name: hr_timesheets hr_timesheets_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_timesheets
    ADD CONSTRAINT hr_timesheets_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: hr_timesheets hr_timesheets_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_timesheets
    ADD CONSTRAINT hr_timesheets_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.hr_work_groups(id) ON DELETE CASCADE;


--
-- Name: hr_work_groups hr_work_groups_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hr_work_groups
    ADD CONSTRAINT hr_work_groups_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: insurance_history_requests insurance_history_requests_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_history_requests
    ADD CONSTRAINT insurance_history_requests_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: insurance_history_requests insurance_history_requests_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_history_requests
    ADD CONSTRAINT insurance_history_requests_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;


--
-- Name: insurance_periods insurance_periods_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_periods
    ADD CONSTRAINT insurance_periods_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: insurance_periods insurance_periods_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_periods
    ADD CONSTRAINT insurance_periods_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;


--
-- Name: insurance_policies insurance_policies_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_policies
    ADD CONSTRAINT insurance_policies_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: insurance_policies insurance_policies_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_policies
    ADD CONSTRAINT insurance_policies_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE SET NULL;


--
-- Name: investor_flows investor_flows_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investor_flows
    ADD CONSTRAINT investor_flows_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: investor_flows investor_flows_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investor_flows
    ADD CONSTRAINT investor_flows_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: investor_flows investor_flows_stake_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investor_flows
    ADD CONSTRAINT investor_flows_stake_id_fkey FOREIGN KEY (stake_id) REFERENCES public.investor_stakes(id) ON DELETE CASCADE;


--
-- Name: investor_stakes investor_stakes_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investor_stakes
    ADD CONSTRAINT investor_stakes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: investor_stakes investor_stakes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investor_stakes
    ADD CONSTRAINT investor_stakes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: invoice_categories invoice_categories_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_categories
    ADD CONSTRAINT invoice_categories_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: invoice_counters invoice_counters_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_counters
    ADD CONSTRAINT invoice_counters_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: invoice_deductions invoice_deductions_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_deductions
    ADD CONSTRAINT invoice_deductions_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: invoice_deductions invoice_deductions_contract_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_deductions
    ADD CONSTRAINT invoice_deductions_contract_id_fkey FOREIGN KEY (contract_id) REFERENCES public.project_contracts(id) ON DELETE SET NULL;


--
-- Name: invoice_deductions invoice_deductions_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_deductions
    ADD CONSTRAINT invoice_deductions_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE CASCADE;


--
-- Name: invoice_deductions invoice_deductions_ksef_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_deductions
    ADD CONSTRAINT invoice_deductions_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;


--
-- Name: invoice_deductions invoice_deductions_payment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_deductions
    ADD CONSTRAINT invoice_deductions_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.sales_invoice_payments(id) ON DELETE SET NULL;


--
-- Name: invoice_emails invoice_emails_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_emails
    ADD CONSTRAINT invoice_emails_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: invoice_emails invoice_emails_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_emails
    ADD CONSTRAINT invoice_emails_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE CASCADE;


--
-- Name: invoice_line_allocations invoice_line_allocations_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_line_allocations
    ADD CONSTRAINT invoice_line_allocations_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.invoice_categories(id) ON DELETE SET NULL;


--
-- Name: invoice_line_allocations invoice_line_allocations_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_line_allocations
    ADD CONSTRAINT invoice_line_allocations_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;


--
-- Name: invoice_line_allocations invoice_line_allocations_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_line_allocations
    ADD CONSTRAINT invoice_line_allocations_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: invoice_line_allocations invoice_line_allocations_scope_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_line_allocations
    ADD CONSTRAINT invoice_line_allocations_scope_id_fkey FOREIGN KEY (scope_id) REFERENCES public.invoice_scopes(id) ON DELETE SET NULL;


--
-- Name: invoice_numbering_checks invoice_numbering_checks_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_numbering_checks
    ADD CONSTRAINT invoice_numbering_checks_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: invoice_numbering_dismissed invoice_numbering_dismissed_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_numbering_dismissed
    ADD CONSTRAINT invoice_numbering_dismissed_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: invoice_print_logos invoice_print_logos_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_print_logos
    ADD CONSTRAINT invoice_print_logos_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: invoice_products invoice_products_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_products
    ADD CONSTRAINT invoice_products_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: invoice_products invoice_products_department_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_products
    ADD CONSTRAINT invoice_products_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.product_departments(id) ON DELETE SET NULL;


--
-- Name: invoice_products invoice_products_kit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_products
    ADD CONSTRAINT invoice_products_kit_id_fkey FOREIGN KEY (kit_id) REFERENCES public.costing_kits(id) ON DELETE SET NULL;


--
-- Name: invoice_relations invoice_relations_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_relations
    ADD CONSTRAINT invoice_relations_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;


--
-- Name: invoice_relations invoice_relations_related_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_relations
    ADD CONSTRAINT invoice_relations_related_invoice_id_fkey FOREIGN KEY (related_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;


--
-- Name: invoice_scopes invoice_scopes_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_scopes
    ADD CONSTRAINT invoice_scopes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: invoice_settings invoice_settings_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_settings
    ADD CONSTRAINT invoice_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: invoice_stores invoice_stores_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_stores
    ADD CONSTRAINT invoice_stores_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: job_valuations job_valuations_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_valuations
    ADD CONSTRAINT job_valuations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: jpk_files jpk_files_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jpk_files
    ADD CONSTRAINT jpk_files_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: kpir_entries kpir_entries_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpir_entries
    ADD CONSTRAINT kpir_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: kpir_inventories kpir_inventories_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpir_inventories
    ADD CONSTRAINT kpir_inventories_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: kpir_overrides kpir_overrides_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpir_overrides
    ADD CONSTRAINT kpir_overrides_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: ksef_auth_sessions ksef_auth_sessions_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_auth_sessions
    ADD CONSTRAINT ksef_auth_sessions_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: ksef_error_logs ksef_error_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_error_logs
    ADD CONSTRAINT ksef_error_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: ksef_imported_invoices ksef_imported_invoices_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.invoice_categories(id) ON DELETE SET NULL;


--
-- Name: ksef_imported_invoices ksef_imported_invoices_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: ksef_imported_invoices ksef_imported_invoices_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE SET NULL;


--
-- Name: ksef_imported_invoices ksef_imported_invoices_lease_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_lease_id_fkey FOREIGN KEY (lease_id) REFERENCES public.leases(id) ON DELETE SET NULL;


--
-- Name: ksef_imported_invoices ksef_imported_invoices_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: ksef_imported_invoices ksef_imported_invoices_related_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_related_invoice_id_fkey FOREIGN KEY (related_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL;


--
-- Name: ksef_imported_invoices ksef_imported_invoices_scope_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_scope_id_fkey FOREIGN KEY (scope_id) REFERENCES public.invoice_scopes(id) ON DELETE SET NULL;


--
-- Name: ksef_imported_invoices ksef_imported_invoices_store_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_store_id_fkey FOREIGN KEY (store_id) REFERENCES public.invoice_stores(id) ON DELETE SET NULL;


--
-- Name: ksef_imported_invoices ksef_imported_invoices_suggested_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_suggested_project_id_fkey FOREIGN KEY (suggested_project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: ksef_imported_invoices ksef_imported_invoices_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_imported_invoices
    ADD CONSTRAINT ksef_imported_invoices_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE SET NULL;


--
-- Name: ksef_integrations ksef_integrations_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_integrations
    ADD CONSTRAINT ksef_integrations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: ksef_send_passes ksef_send_passes_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_send_passes
    ADD CONSTRAINT ksef_send_passes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: ksef_sync_runs ksef_sync_runs_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ksef_sync_runs
    ADD CONSTRAINT ksef_sync_runs_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: late_document_alerts late_document_alerts_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.late_document_alerts
    ADD CONSTRAINT late_document_alerts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: late_document_alerts late_document_alerts_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.late_document_alerts
    ADD CONSTRAINT late_document_alerts_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE SET NULL;


--
-- Name: leases leases_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leases
    ADD CONSTRAINT leases_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: leases leases_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leases
    ADD CONSTRAINT leases_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE SET NULL;


--
-- Name: leases leases_fixed_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leases
    ADD CONSTRAINT leases_fixed_asset_id_fkey FOREIGN KEY (fixed_asset_id) REFERENCES public.fixed_assets(id) ON DELETE SET NULL;


--
-- Name: leases leases_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leases
    ADD CONSTRAINT leases_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE SET NULL;


--
-- Name: mail_account_hidden mail_account_hidden_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_account_hidden
    ADD CONSTRAINT mail_account_hidden_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.mail_accounts(id) ON DELETE CASCADE;


--
-- Name: mail_account_hidden mail_account_hidden_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_account_hidden
    ADD CONSTRAINT mail_account_hidden_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: mail_account_hidden mail_account_hidden_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_account_hidden
    ADD CONSTRAINT mail_account_hidden_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_account_members mail_account_members_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_account_members
    ADD CONSTRAINT mail_account_members_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.mail_accounts(id) ON DELETE CASCADE;


--
-- Name: mail_account_members mail_account_members_added_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_account_members
    ADD CONSTRAINT mail_account_members_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: mail_account_members mail_account_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_account_members
    ADD CONSTRAINT mail_account_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_accounts mail_accounts_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_accounts
    ADD CONSTRAINT mail_accounts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: mail_accounts mail_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_accounts
    ADD CONSTRAINT mail_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_misk_inbox_access mail_misk_inbox_access_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_misk_inbox_access
    ADD CONSTRAINT mail_misk_inbox_access_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: mail_misk_inbox_access mail_misk_inbox_access_set_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_misk_inbox_access
    ADD CONSTRAINT mail_misk_inbox_access_set_by_fkey FOREIGN KEY (set_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: mail_misk_inbox_access mail_misk_inbox_access_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_misk_inbox_access
    ADD CONSTRAINT mail_misk_inbox_access_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_user_prefs mail_user_prefs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_user_prefs
    ADD CONSTRAINT mail_user_prefs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: message_attachments message_attachments_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_attachments
    ADD CONSTRAINT message_attachments_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: message_attachments message_attachments_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_attachments
    ADD CONSTRAINT message_attachments_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.messages(id) ON DELETE CASCADE;


--
-- Name: message_attachments message_attachments_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_attachments
    ADD CONSTRAINT message_attachments_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.message_threads(id) ON DELETE CASCADE;


--
-- Name: message_attachments message_attachments_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_attachments
    ADD CONSTRAINT message_attachments_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: message_signatures message_signatures_attachment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_signatures
    ADD CONSTRAINT message_signatures_attachment_id_fkey FOREIGN KEY (attachment_id) REFERENCES public.message_attachments(id) ON DELETE CASCADE;


--
-- Name: message_signatures message_signatures_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_signatures
    ADD CONSTRAINT message_signatures_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.message_threads(id) ON DELETE CASCADE;


--
-- Name: message_signatures message_signatures_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_signatures
    ADD CONSTRAINT message_signatures_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: message_thread_members message_thread_members_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_thread_members
    ADD CONSTRAINT message_thread_members_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.message_threads(id) ON DELETE CASCADE;


--
-- Name: message_thread_members message_thread_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_thread_members
    ADD CONSTRAINT message_thread_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: message_threads message_threads_assigned_to_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_threads
    ADD CONSTRAINT message_threads_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: message_threads message_threads_client_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_threads
    ADD CONSTRAINT message_threads_client_user_id_fkey FOREIGN KEY (client_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: message_threads message_threads_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_threads
    ADD CONSTRAINT message_threads_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: message_threads message_threads_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_threads
    ADD CONSTRAINT message_threads_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: message_threads message_threads_taken_over_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_threads
    ADD CONSTRAINT message_threads_taken_over_by_fkey FOREIGN KEY (taken_over_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: messages messages_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: messages messages_reply_to_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_reply_to_id_fkey FOREIGN KEY (reply_to_id) REFERENCES public.messages(id) ON DELETE SET NULL;


--
-- Name: messages messages_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: messages messages_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.message_threads(id) ON DELETE CASCADE;


--
-- Name: mf_submissions mf_submissions_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mf_submissions
    ADD CONSTRAINT mf_submissions_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: miska_action_log miska_action_log_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_action_log
    ADD CONSTRAINT miska_action_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: miska_document_decisions miska_document_decisions_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_document_decisions
    ADD CONSTRAINT miska_document_decisions_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: miska_document_decisions miska_document_decisions_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_document_decisions
    ADD CONSTRAINT miska_document_decisions_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;


--
-- Name: miska_help_bubble miska_help_bubble_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_help_bubble
    ADD CONSTRAINT miska_help_bubble_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: miska_learning_events miska_learning_events_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_learning_events
    ADD CONSTRAINT miska_learning_events_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: miska_learning_events miska_learning_events_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_learning_events
    ADD CONSTRAINT miska_learning_events_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;


--
-- Name: miska_reminders miska_reminders_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_reminders
    ADD CONSTRAINT miska_reminders_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: miska_suggestions miska_suggestions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_suggestions
    ADD CONSTRAINT miska_suggestions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: miska_user_prefs miska_user_prefs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.miska_user_prefs
    ADD CONSTRAINT miska_user_prefs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: month_closing_changes month_closing_changes_closing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.month_closing_changes
    ADD CONSTRAINT month_closing_changes_closing_id_fkey FOREIGN KEY (closing_id) REFERENCES public.month_closings(id) ON DELETE CASCADE;


--
-- Name: month_closing_changes month_closing_changes_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.month_closing_changes
    ADD CONSTRAINT month_closing_changes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: month_closings month_closings_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.month_closings
    ADD CONSTRAINT month_closings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: monthly_checklists monthly_checklists_client_confirmed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.monthly_checklists
    ADD CONSTRAINT monthly_checklists_client_confirmed_by_fkey FOREIGN KEY (client_confirmed_by) REFERENCES public.users(id);


--
-- Name: monthly_checklists monthly_checklists_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.monthly_checklists
    ADD CONSTRAINT monthly_checklists_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: offer_costing_settings offer_costing_settings_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offer_costing_settings
    ADD CONSTRAINT offer_costing_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: offer_item_synonyms offer_item_synonyms_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offer_item_synonyms
    ADD CONSTRAINT offer_item_synonyms_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: offer_item_synonyms offer_item_synonyms_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.offer_item_synonyms
    ADD CONSTRAINT offer_item_synonyms_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.invoice_products(id) ON DELETE CASCADE;


--
-- Name: office_client_settings office_client_settings_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_client_settings
    ADD CONSTRAINT office_client_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: office_commission_offices office_commission_offices_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_commission_offices
    ADD CONSTRAINT office_commission_offices_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: office_commissions office_commissions_client_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_commissions
    ADD CONSTRAINT office_commissions_client_company_id_fkey FOREIGN KEY (client_company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: office_commissions office_commissions_commission_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_commissions
    ADD CONSTRAINT office_commissions_commission_invoice_id_fkey FOREIGN KEY (commission_invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;


--
-- Name: office_commissions office_commissions_corrects_commission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_commissions
    ADD CONSTRAINT office_commissions_corrects_commission_id_fkey FOREIGN KEY (corrects_commission_id) REFERENCES public.office_commissions(id) ON DELETE SET NULL;


--
-- Name: office_commissions office_commissions_office_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_commissions
    ADD CONSTRAINT office_commissions_office_company_id_fkey FOREIGN KEY (office_company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: office_commissions office_commissions_source_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_commissions
    ADD CONSTRAINT office_commissions_source_invoice_id_fkey FOREIGN KEY (source_invoice_id) REFERENCES public.sales_invoices(id) ON DELETE CASCADE;


--
-- Name: office_staff_rates office_staff_rates_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_staff_rates
    ADD CONSTRAINT office_staff_rates_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: office_status_marks office_status_marks_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_status_marks
    ADD CONSTRAINT office_status_marks_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: office_time_auto office_time_auto_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_time_auto
    ADD CONSTRAINT office_time_auto_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: office_time_auto office_time_auto_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_time_auto
    ADD CONSTRAINT office_time_auto_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: office_time_entries office_time_entries_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_time_entries
    ADD CONSTRAINT office_time_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: office_time_entries office_time_entries_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_time_entries
    ADD CONSTRAINT office_time_entries_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: office_time_settings office_time_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.office_time_settings
    ADD CONSTRAINT office_time_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: payroll_ai_validations payroll_ai_validations_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_ai_validations
    ADD CONSTRAINT payroll_ai_validations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: payroll_ai_validations payroll_ai_validations_payroll_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_ai_validations
    ADD CONSTRAINT payroll_ai_validations_payroll_list_id_fkey FOREIGN KEY (payroll_list_id) REFERENCES public.payroll_lists(id) ON DELETE CASCADE;


--
-- Name: payroll_audit_log payroll_audit_log_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_audit_log
    ADD CONSTRAINT payroll_audit_log_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: payroll_audit_log payroll_audit_log_payroll_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_audit_log
    ADD CONSTRAINT payroll_audit_log_payroll_list_id_fkey FOREIGN KEY (payroll_list_id) REFERENCES public.payroll_lists(id) ON DELETE CASCADE;


--
-- Name: payroll_entries payroll_entries_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_entries
    ADD CONSTRAINT payroll_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: payroll_entries payroll_entries_contract_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_entries
    ADD CONSTRAINT payroll_entries_contract_id_fkey FOREIGN KEY (contract_id) REFERENCES public.employment_contracts(id) ON DELETE SET NULL;


--
-- Name: payroll_entries payroll_entries_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_entries
    ADD CONSTRAINT payroll_entries_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;


--
-- Name: payroll_entries payroll_entries_payroll_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_entries
    ADD CONSTRAINT payroll_entries_payroll_list_id_fkey FOREIGN KEY (payroll_list_id) REFERENCES public.payroll_lists(id) ON DELETE CASCADE;


--
-- Name: payroll_lists payroll_lists_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_lists
    ADD CONSTRAINT payroll_lists_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: person_overlap_scans person_overlap_scans_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_overlap_scans
    ADD CONSTRAINT person_overlap_scans_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: person_overlaps person_overlaps_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.person_overlaps
    ADD CONSTRAINT person_overlaps_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: personal_access_grants personal_access_grants_advisor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_access_grants
    ADD CONSTRAINT personal_access_grants_advisor_id_fkey FOREIGN KEY (advisor_id) REFERENCES public.tax_advisors(id) ON DELETE SET NULL;


--
-- Name: personal_access_grants personal_access_grants_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_access_grants
    ADD CONSTRAINT personal_access_grants_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: personal_accounts personal_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_accounts
    ADD CONSTRAINT personal_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: personal_ai_usage personal_ai_usage_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_ai_usage
    ADD CONSTRAINT personal_ai_usage_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: personal_plans personal_plans_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_plans
    ADD CONSTRAINT personal_plans_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: personal_tax_documents personal_tax_documents_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_tax_documents
    ADD CONSTRAINT personal_tax_documents_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: phone_claims phone_claims_claimant_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phone_claims
    ADD CONSTRAINT phone_claims_claimant_user_id_fkey FOREIGN KEY (claimant_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: phone_claims phone_claims_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phone_claims
    ADD CONSTRAINT phone_claims_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: phone_verifications phone_verifications_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phone_verifications
    ADD CONSTRAINT phone_verifications_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: phone_verifications phone_verifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phone_verifications
    ADD CONSTRAINT phone_verifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: pit_declarations pit_declarations_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pit_declarations
    ADD CONSTRAINT pit_declarations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: pit_declarations pit_declarations_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pit_declarations
    ADD CONSTRAINT pit_declarations_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE SET NULL;


--
-- Name: pit_declarations pit_declarations_payroll_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pit_declarations
    ADD CONSTRAINT pit_declarations_payroll_list_id_fkey FOREIGN KEY (payroll_list_id) REFERENCES public.payroll_lists(id) ON DELETE SET NULL;


--
-- Name: pit_settings pit_settings_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pit_settings
    ADD CONSTRAINT pit_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: pkd_checks pkd_checks_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pkd_checks
    ADD CONSTRAINT pkd_checks_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: planned_absences planned_absences_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.planned_absences
    ADD CONSTRAINT planned_absences_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: planned_absences planned_absences_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.planned_absences
    ADD CONSTRAINT planned_absences_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: planned_absences planned_absences_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.planned_absences
    ADD CONSTRAINT planned_absences_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: privacy_consents privacy_consents_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.privacy_consents
    ADD CONSTRAINT privacy_consents_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: product_departments product_departments_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_departments
    ADD CONSTRAINT product_departments_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: project_budget_alerts project_budget_alerts_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_budget_alerts
    ADD CONSTRAINT project_budget_alerts_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_budget_assignments project_budget_assignments_line_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_budget_assignments
    ADD CONSTRAINT project_budget_assignments_line_id_fkey FOREIGN KEY (line_id) REFERENCES public.project_budget_lines(id) ON DELETE CASCADE;


--
-- Name: project_budget_assignments project_budget_assignments_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_budget_assignments
    ADD CONSTRAINT project_budget_assignments_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_budget_lines project_budget_lines_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_budget_lines
    ADD CONSTRAINT project_budget_lines_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.invoice_categories(id) ON DELETE SET NULL;


--
-- Name: project_budget_lines project_budget_lines_offer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_budget_lines
    ADD CONSTRAINT project_budget_lines_offer_id_fkey FOREIGN KEY (offer_id) REFERENCES public.sales_offers(id) ON DELETE SET NULL;


--
-- Name: project_budget_lines project_budget_lines_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_budget_lines
    ADD CONSTRAINT project_budget_lines_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_budget_lines project_budget_lines_scope_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_budget_lines
    ADD CONSTRAINT project_budget_lines_scope_id_fkey FOREIGN KEY (scope_id) REFERENCES public.invoice_scopes(id) ON DELETE SET NULL;


--
-- Name: project_contracts project_contracts_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contracts
    ADD CONSTRAINT project_contracts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: project_contracts project_contracts_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contracts
    ADD CONSTRAINT project_contracts_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_diary_entries project_diary_entries_budget_line_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_diary_entries
    ADD CONSTRAINT project_diary_entries_budget_line_id_fkey FOREIGN KEY (budget_line_id) REFERENCES public.project_budget_lines(id) ON DELETE SET NULL;


--
-- Name: project_diary_entries project_diary_entries_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_diary_entries
    ADD CONSTRAINT project_diary_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: project_diary_entries project_diary_entries_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_diary_entries
    ADD CONSTRAINT project_diary_entries_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_expenses project_expenses_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_expenses
    ADD CONSTRAINT project_expenses_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: projects projects_budget_offer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_budget_offer_id_fkey FOREIGN KEY (budget_offer_id) REFERENCES public.sales_offers(id) ON DELETE SET NULL;


--
-- Name: projects projects_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: protocol_project_requests protocol_project_requests_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_project_requests
    ADD CONSTRAINT protocol_project_requests_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: protocol_project_requests protocol_project_requests_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_project_requests
    ADD CONSTRAINT protocol_project_requests_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: protocol_project_requests protocol_project_requests_writer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_project_requests
    ADD CONSTRAINT protocol_project_requests_writer_id_fkey FOREIGN KEY (writer_id) REFERENCES public.protocol_writers(id) ON DELETE CASCADE;


--
-- Name: protocol_writer_offers protocol_writer_offers_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writer_offers
    ADD CONSTRAINT protocol_writer_offers_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: protocol_writer_offers protocol_writer_offers_from_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writer_offers
    ADD CONSTRAINT protocol_writer_offers_from_company_id_fkey FOREIGN KEY (from_company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: protocol_writer_offers protocol_writer_offers_from_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writer_offers
    ADD CONSTRAINT protocol_writer_offers_from_user_id_fkey FOREIGN KEY (from_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: protocol_writer_offers protocol_writer_offers_writer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writer_offers
    ADD CONSTRAINT protocol_writer_offers_writer_id_fkey FOREIGN KEY (writer_id) REFERENCES public.protocol_writers(id) ON DELETE SET NULL;


--
-- Name: protocol_writer_projects protocol_writer_projects_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writer_projects
    ADD CONSTRAINT protocol_writer_projects_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: protocol_writer_projects protocol_writer_projects_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writer_projects
    ADD CONSTRAINT protocol_writer_projects_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: protocol_writer_projects protocol_writer_projects_writer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writer_projects
    ADD CONSTRAINT protocol_writer_projects_writer_id_fkey FOREIGN KEY (writer_id) REFERENCES public.protocol_writers(id) ON DELETE CASCADE;


--
-- Name: protocol_writers protocol_writers_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writers
    ADD CONSTRAINT protocol_writers_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: protocol_writers protocol_writers_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_writers
    ADD CONSTRAINT protocol_writers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: public_tender_marks public_tender_marks_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.public_tender_marks
    ADD CONSTRAINT public_tender_marks_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: public_tender_marks public_tender_marks_offer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.public_tender_marks
    ADD CONSTRAINT public_tender_marks_offer_id_fkey FOREIGN KEY (offer_id) REFERENCES public.sales_offers(id) ON DELETE SET NULL;


--
-- Name: public_tender_marks public_tender_marks_tender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.public_tender_marks
    ADD CONSTRAINT public_tender_marks_tender_id_fkey FOREIGN KEY (tender_id) REFERENCES public.public_tenders(id) ON DELETE CASCADE;


--
-- Name: purchase_invoice_payments purchase_invoice_payments_bank_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_invoice_payments
    ADD CONSTRAINT purchase_invoice_payments_bank_transaction_id_fkey FOREIGN KEY (bank_transaction_id) REFERENCES public.bank_transactions(id) ON DELETE CASCADE;


--
-- Name: purchase_invoice_payments purchase_invoice_payments_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_invoice_payments
    ADD CONSTRAINT purchase_invoice_payments_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: purchase_invoice_payments purchase_invoice_payments_ksef_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_invoice_payments
    ADD CONSTRAINT purchase_invoice_payments_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;


--
-- Name: purchase_notices purchase_notices_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_notices
    ADD CONSTRAINT purchase_notices_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL;


--
-- Name: purchase_notices purchase_notices_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_notices
    ADD CONSTRAINT purchase_notices_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: push_subscriptions push_subscriptions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: received_delivery_note_lines received_delivery_note_lines_note_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.received_delivery_note_lines
    ADD CONSTRAINT received_delivery_note_lines_note_id_fkey FOREIGN KEY (note_id) REFERENCES public.received_delivery_notes(id) ON DELETE CASCADE;


--
-- Name: received_delivery_note_lines received_delivery_note_lines_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.received_delivery_note_lines
    ADD CONSTRAINT received_delivery_note_lines_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: received_delivery_notes received_delivery_notes_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.received_delivery_notes
    ADD CONSTRAINT received_delivery_notes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: received_delivery_notes received_delivery_notes_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.received_delivery_notes
    ADD CONSTRAINT received_delivery_notes_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL;


--
-- Name: recurring_invoices recurring_invoices_buyer_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_invoices
    ADD CONSTRAINT recurring_invoices_buyer_company_id_fkey FOREIGN KEY (buyer_company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: recurring_invoices recurring_invoices_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_invoices
    ADD CONSTRAINT recurring_invoices_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: recurring_invoices recurring_invoices_template_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_invoices
    ADD CONSTRAINT recurring_invoices_template_invoice_id_fkey FOREIGN KEY (template_invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;


--
-- Name: recurring_invoices recurring_invoices_usage_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_invoices
    ADD CONSTRAINT recurring_invoices_usage_company_id_fkey FOREIGN KEY (usage_company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: referral_codes referral_codes_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_codes
    ADD CONSTRAINT referral_codes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: referral_codes referral_codes_credit_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_codes
    ADD CONSTRAINT referral_codes_credit_company_id_fkey FOREIGN KEY (credit_company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: referral_codes referral_codes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_codes
    ADD CONSTRAINT referral_codes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: referral_commissions referral_commissions_beneficiary_code_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_commissions
    ADD CONSTRAINT referral_commissions_beneficiary_code_id_fkey FOREIGN KEY (beneficiary_code_id) REFERENCES public.referral_codes(id) ON DELETE CASCADE;


--
-- Name: referral_commissions referral_commissions_beneficiary_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_commissions
    ADD CONSTRAINT referral_commissions_beneficiary_user_id_fkey FOREIGN KEY (beneficiary_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: referral_commissions referral_commissions_referral_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_commissions
    ADD CONSTRAINT referral_commissions_referral_id_fkey FOREIGN KEY (referral_id) REFERENCES public.referrals(id) ON DELETE CASCADE;


--
-- Name: referral_commissions referral_commissions_source_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_commissions
    ADD CONSTRAINT referral_commissions_source_invoice_id_fkey FOREIGN KEY (source_invoice_id) REFERENCES public.sales_invoices(id) ON DELETE CASCADE;


--
-- Name: referral_invoice_lines referral_invoice_lines_code_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_invoice_lines
    ADD CONSTRAINT referral_invoice_lines_code_id_fkey FOREIGN KEY (code_id) REFERENCES public.referral_codes(id) ON DELETE SET NULL;


--
-- Name: referral_invoice_lines referral_invoice_lines_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_invoice_lines
    ADD CONSTRAINT referral_invoice_lines_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE CASCADE;


--
-- Name: referral_invoice_lines referral_invoice_lines_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_invoice_lines
    ADD CONSTRAINT referral_invoice_lines_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: referrals referrals_level2_code_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_level2_code_id_fkey FOREIGN KEY (level2_code_id) REFERENCES public.referral_codes(id) ON DELETE SET NULL;


--
-- Name: referrals referrals_level2_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_level2_user_id_fkey FOREIGN KEY (level2_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: referrals referrals_level3_code_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_level3_code_id_fkey FOREIGN KEY (level3_code_id) REFERENCES public.referral_codes(id) ON DELETE SET NULL;


--
-- Name: referrals referrals_referred_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_referred_company_id_fkey FOREIGN KEY (referred_company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: referrals referrals_referred_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_referred_user_id_fkey FOREIGN KEY (referred_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: referrals referrals_referrer_code_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_referrer_code_id_fkey FOREIGN KEY (referrer_code_id) REFERENCES public.referral_codes(id) ON DELETE SET NULL;


--
-- Name: referrals referrals_referrer_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_referrer_user_id_fkey FOREIGN KEY (referrer_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: sales_invoice_attachments sales_invoice_attachments_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_attachments
    ADD CONSTRAINT sales_invoice_attachments_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: sales_invoice_attachments sales_invoice_attachments_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_attachments
    ADD CONSTRAINT sales_invoice_attachments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE CASCADE;


--
-- Name: sales_invoice_attachments sales_invoice_attachments_ksef_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_attachments
    ADD CONSTRAINT sales_invoice_attachments_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;


--
-- Name: sales_invoice_items sales_invoice_items_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_items
    ADD CONSTRAINT sales_invoice_items_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE CASCADE;


--
-- Name: sales_invoice_items sales_invoice_items_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_items
    ADD CONSTRAINT sales_invoice_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.invoice_products(id) ON DELETE SET NULL;


--
-- Name: sales_invoice_payments sales_invoice_payments_archived_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_payments
    ADD CONSTRAINT sales_invoice_payments_archived_invoice_id_fkey FOREIGN KEY (archived_invoice_id) REFERENCES public.archived_invoices(id) ON DELETE CASCADE;


--
-- Name: sales_invoice_payments sales_invoice_payments_bank_tx_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_payments
    ADD CONSTRAINT sales_invoice_payments_bank_tx_fk FOREIGN KEY (bank_transaction_id) REFERENCES public.bank_transactions(id) ON DELETE SET NULL;


--
-- Name: sales_invoice_payments sales_invoice_payments_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_payments
    ADD CONSTRAINT sales_invoice_payments_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: sales_invoice_payments sales_invoice_payments_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_payments
    ADD CONSTRAINT sales_invoice_payments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE CASCADE;


--
-- Name: sales_invoice_payments sales_invoice_payments_ksef_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoice_payments
    ADD CONSTRAINT sales_invoice_payments_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE;


--
-- Name: sales_invoices sales_invoices_bank_account_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoices
    ADD CONSTRAINT sales_invoices_bank_account_fk FOREIGN KEY (bank_account_id) REFERENCES public.company_bank_accounts(id) ON DELETE SET NULL;


--
-- Name: sales_invoices sales_invoices_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoices
    ADD CONSTRAINT sales_invoices_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: sales_invoices sales_invoices_corrected_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoices
    ADD CONSTRAINT sales_invoices_corrected_fk FOREIGN KEY (corrected_invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;


--
-- Name: sales_invoices sales_invoices_print_logo_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoices
    ADD CONSTRAINT sales_invoices_print_logo_id_fkey FOREIGN KEY (print_logo_id) REFERENCES public.invoice_print_logos(id) ON DELETE SET NULL;


--
-- Name: sales_invoices sales_invoices_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_invoices
    ADD CONSTRAINT sales_invoices_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: sales_offers sales_offers_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_offers
    ADD CONSTRAINT sales_offers_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: sales_offers sales_offers_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_offers
    ADD CONSTRAINT sales_offers_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;


--
-- Name: sales_offers sales_offers_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_offers
    ADD CONSTRAINT sales_offers_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: sales_offers sales_offers_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_offers
    ADD CONSTRAINT sales_offers_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.sales_offers(id) ON DELETE SET NULL;


--
-- Name: shop_connections shop_connections_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_connections
    ADD CONSTRAINT shop_connections_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: shop_orders shop_orders_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_orders
    ADD CONSTRAINT shop_orders_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: shop_orders shop_orders_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_orders
    ADD CONSTRAINT shop_orders_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.shop_connections(id) ON DELETE SET NULL;


--
-- Name: shop_settlement_ops shop_settlement_ops_bank_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_settlement_ops
    ADD CONSTRAINT shop_settlement_ops_bank_transaction_id_fkey FOREIGN KEY (bank_transaction_id) REFERENCES public.bank_transactions(id) ON DELETE SET NULL;


--
-- Name: shop_settlement_ops shop_settlement_ops_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_settlement_ops
    ADD CONSTRAINT shop_settlement_ops_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: shop_settlement_ops shop_settlement_ops_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_settlement_ops
    ADD CONSTRAINT shop_settlement_ops_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.shop_connections(id) ON DELETE SET NULL;


--
-- Name: shop_settlement_ops shop_settlement_ops_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_settlement_ops
    ADD CONSTRAINT shop_settlement_ops_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.shop_orders(id) ON DELETE SET NULL;


--
-- Name: shop_settlement_ops shop_settlement_ops_sales_payment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_settlement_ops
    ADD CONSTRAINT shop_settlement_ops_sales_payment_id_fkey FOREIGN KEY (sales_payment_id) REFERENCES public.sales_invoice_payments(id) ON DELETE SET NULL;


--
-- Name: site_protocols site_protocols_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_protocols
    ADD CONSTRAINT site_protocols_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: site_protocols site_protocols_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_protocols
    ADD CONSTRAINT site_protocols_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;


--
-- Name: site_protocols site_protocols_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_protocols
    ADD CONSTRAINT site_protocols_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: site_protocols site_protocols_writer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_protocols
    ADD CONSTRAINT site_protocols_writer_id_fkey FOREIGN KEY (writer_id) REFERENCES public.protocol_writers(id) ON DELETE SET NULL;


--
-- Name: site_work_entries site_work_entries_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_work_entries
    ADD CONSTRAINT site_work_entries_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: site_work_entries site_work_entries_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_work_entries
    ADD CONSTRAINT site_work_entries_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE SET NULL;


--
-- Name: site_work_entries site_work_entries_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_work_entries
    ADD CONSTRAINT site_work_entries_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: site_work_entries site_work_entries_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_work_entries
    ADD CONSTRAINT site_work_entries_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.site_workers(id) ON DELETE CASCADE;


--
-- Name: site_worker_assignments site_worker_assignments_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_worker_assignments
    ADD CONSTRAINT site_worker_assignments_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: site_worker_assignments site_worker_assignments_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_worker_assignments
    ADD CONSTRAINT site_worker_assignments_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: site_worker_assignments site_worker_assignments_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_worker_assignments
    ADD CONSTRAINT site_worker_assignments_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.site_workers(id) ON DELETE CASCADE;


--
-- Name: site_workers site_workers_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_workers
    ADD CONSTRAINT site_workers_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: supplier_prepaid_accounts supplier_prepaid_accounts_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_prepaid_accounts
    ADD CONSTRAINT supplier_prepaid_accounts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tax_advisors tax_advisors_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_advisors
    ADD CONSTRAINT tax_advisors_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: tax_obligation_payments tax_obligation_payments_bank_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_obligation_payments
    ADD CONSTRAINT tax_obligation_payments_bank_transaction_id_fkey FOREIGN KEY (bank_transaction_id) REFERENCES public.bank_transactions(id) ON DELETE CASCADE;


--
-- Name: tax_obligation_payments tax_obligation_payments_obligation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_obligation_payments
    ADD CONSTRAINT tax_obligation_payments_obligation_id_fkey FOREIGN KEY (obligation_id) REFERENCES public.tax_obligations(id) ON DELETE CASCADE;


--
-- Name: tax_obligation_templates tax_obligation_templates_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_obligation_templates
    ADD CONSTRAINT tax_obligation_templates_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tax_returns tax_returns_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_returns
    ADD CONSTRAINT tax_returns_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tax_returns tax_returns_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tax_returns
    ADD CONSTRAINT tax_returns_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: timesheets timesheets_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timesheets
    ADD CONSTRAINT timesheets_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: timesheets timesheets_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timesheets
    ADD CONSTRAINT timesheets_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;


--
-- Name: tire_appointments tire_appointments_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_appointments
    ADD CONSTRAINT tire_appointments_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_appointments tire_appointments_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_appointments
    ADD CONSTRAINT tire_appointments_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.tire_customers(id) ON DELETE CASCADE;


--
-- Name: tire_appointments tire_appointments_set_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_appointments
    ADD CONSTRAINT tire_appointments_set_id_fkey FOREIGN KEY (set_id) REFERENCES public.tire_sets(id) ON DELETE SET NULL;


--
-- Name: tire_charges tire_charges_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_charges
    ADD CONSTRAINT tire_charges_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_charges tire_charges_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_charges
    ADD CONSTRAINT tire_charges_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.tire_customers(id) ON DELETE CASCADE;


--
-- Name: tire_charges tire_charges_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_charges
    ADD CONSTRAINT tire_charges_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.sales_invoices(id) ON DELETE SET NULL;


--
-- Name: tire_charges tire_charges_set_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_charges
    ADD CONSTRAINT tire_charges_set_id_fkey FOREIGN KEY (set_id) REFERENCES public.tire_sets(id) ON DELETE SET NULL;


--
-- Name: tire_charges tire_charges_stay_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_charges
    ADD CONSTRAINT tire_charges_stay_id_fkey FOREIGN KEY (stay_id) REFERENCES public.tire_stays(id) ON DELETE SET NULL;


--
-- Name: tire_customers tire_customers_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_customers
    ADD CONSTRAINT tire_customers_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_events tire_events_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_events
    ADD CONSTRAINT tire_events_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_events tire_events_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_events
    ADD CONSTRAINT tire_events_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.tire_customers(id) ON DELETE CASCADE;


--
-- Name: tire_events tire_events_set_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_events
    ADD CONSTRAINT tire_events_set_id_fkey FOREIGN KEY (set_id) REFERENCES public.tire_sets(id) ON DELETE CASCADE;


--
-- Name: tire_intake_drafts tire_intake_drafts_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_intake_drafts
    ADD CONSTRAINT tire_intake_drafts_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_intake_drafts tire_intake_drafts_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_intake_drafts
    ADD CONSTRAINT tire_intake_drafts_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.tire_customers(id) ON DELETE SET NULL;


--
-- Name: tire_intake_drafts tire_intake_drafts_set_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_intake_drafts
    ADD CONSTRAINT tire_intake_drafts_set_id_fkey FOREIGN KEY (set_id) REFERENCES public.tire_sets(id) ON DELETE SET NULL;


--
-- Name: tire_locations tire_locations_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_locations
    ADD CONSTRAINT tire_locations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_messages tire_messages_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_messages
    ADD CONSTRAINT tire_messages_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_messages tire_messages_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_messages
    ADD CONSTRAINT tire_messages_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.tire_customers(id) ON DELETE CASCADE;


--
-- Name: tire_messages tire_messages_set_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_messages
    ADD CONSTRAINT tire_messages_set_id_fkey FOREIGN KEY (set_id) REFERENCES public.tire_sets(id) ON DELETE SET NULL;


--
-- Name: tire_set_photos tire_set_photos_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_set_photos
    ADD CONSTRAINT tire_set_photos_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_set_photos tire_set_photos_set_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_set_photos
    ADD CONSTRAINT tire_set_photos_set_id_fkey FOREIGN KEY (set_id) REFERENCES public.tire_sets(id) ON DELETE CASCADE;


--
-- Name: tire_sets tire_sets_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_sets
    ADD CONSTRAINT tire_sets_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_sets tire_sets_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_sets
    ADD CONSTRAINT tire_sets_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.tire_customers(id) ON DELETE RESTRICT;


--
-- Name: tire_sets tire_sets_location_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_sets
    ADD CONSTRAINT tire_sets_location_id_fkey FOREIGN KEY (location_id) REFERENCES public.tire_locations(id) ON DELETE SET NULL;


--
-- Name: tire_sets tire_sets_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_sets
    ADD CONSTRAINT tire_sets_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.tire_vehicles(id) ON DELETE SET NULL;


--
-- Name: tire_settings tire_settings_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_settings
    ADD CONSTRAINT tire_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_stays tire_stays_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_stays
    ADD CONSTRAINT tire_stays_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_stays tire_stays_location_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_stays
    ADD CONSTRAINT tire_stays_location_id_fkey FOREIGN KEY (location_id) REFERENCES public.tire_locations(id) ON DELETE SET NULL;


--
-- Name: tire_stays tire_stays_set_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_stays
    ADD CONSTRAINT tire_stays_set_id_fkey FOREIGN KEY (set_id) REFERENCES public.tire_sets(id) ON DELETE CASCADE;


--
-- Name: tire_vehicles tire_vehicles_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_vehicles
    ADD CONSTRAINT tire_vehicles_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: tire_vehicles tire_vehicles_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tire_vehicles
    ADD CONSTRAINT tire_vehicles_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.tire_customers(id) ON DELETE CASCADE;


--
-- Name: usage_pricing usage_pricing_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_pricing
    ADD CONSTRAINT usage_pricing_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: user_accountants user_accountants_accountant_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_accountants
    ADD CONSTRAINT user_accountants_accountant_user_id_fkey FOREIGN KEY (accountant_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_accountants user_accountants_referral_code_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_accountants
    ADD CONSTRAINT user_accountants_referral_code_id_fkey FOREIGN KEY (referral_code_id) REFERENCES public.accountant_referral_codes(id) ON DELETE SET NULL;


--
-- Name: user_accountants user_accountants_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_accountants
    ADD CONSTRAINT user_accountants_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_action_daily user_action_daily_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_action_daily
    ADD CONSTRAINT user_action_daily_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: user_action_daily user_action_daily_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_action_daily
    ADD CONSTRAINT user_action_daily_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_activity_daily user_activity_daily_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_activity_daily
    ADD CONSTRAINT user_activity_daily_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: user_activity_daily user_activity_daily_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_activity_daily
    ADD CONSTRAINT user_activity_daily_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_login_events user_login_events_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_login_events
    ADD CONSTRAINT user_login_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_notices user_notices_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_notices
    ADD CONSTRAINT user_notices_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: value_survey value_survey_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.value_survey
    ADD CONSTRAINT value_survey_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: value_survey value_survey_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.value_survey
    ADD CONSTRAINT value_survey_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: vehicle_events vehicle_events_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_events
    ADD CONSTRAINT vehicle_events_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: vehicle_events vehicle_events_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_events
    ADD CONSTRAINT vehicle_events_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE SET NULL;


--
-- Name: vehicle_events vehicle_events_ksef_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_events
    ADD CONSTRAINT vehicle_events_ksef_invoice_id_fkey FOREIGN KEY (ksef_invoice_id) REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL;


--
-- Name: vehicle_events vehicle_events_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_events
    ADD CONSTRAINT vehicle_events_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE CASCADE;


--
-- Name: vehicle_mileage_months vehicle_mileage_months_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_mileage_months
    ADD CONSTRAINT vehicle_mileage_months_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: vehicle_mileage_months vehicle_mileage_months_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_mileage_months
    ADD CONSTRAINT vehicle_mileage_months_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE CASCADE;


--
-- Name: vehicle_routes vehicle_routes_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_routes
    ADD CONSTRAINT vehicle_routes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: vehicle_trips vehicle_trips_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_trips
    ADD CONSTRAINT vehicle_trips_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: vehicle_trips vehicle_trips_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_trips
    ADD CONSTRAINT vehicle_trips_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE CASCADE;


--
-- Name: vehicles vehicles_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicles
    ADD CONSTRAINT vehicles_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: voice_messages voice_messages_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.voice_messages
    ADD CONSTRAINT voice_messages_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: warehouse_categories warehouse_categories_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_categories
    ADD CONSTRAINT warehouse_categories_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: warehouse_item_aliases warehouse_item_aliases_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_item_aliases
    ADD CONSTRAINT warehouse_item_aliases_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: warehouse_item_aliases warehouse_item_aliases_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_item_aliases
    ADD CONSTRAINT warehouse_item_aliases_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.warehouse_items(id) ON DELETE CASCADE;


--
-- Name: warehouse_items warehouse_items_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_items
    ADD CONSTRAINT warehouse_items_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: warehouse_moves warehouse_moves_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_moves
    ADD CONSTRAINT warehouse_moves_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: warehouse_moves warehouse_moves_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_moves
    ADD CONSTRAINT warehouse_moves_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.warehouse_items(id) ON DELETE CASCADE;


--
-- Name: warehouse_moves warehouse_moves_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_moves
    ADD CONSTRAINT warehouse_moves_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: warehouse_moves warehouse_moves_shop_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_moves
    ADD CONSTRAINT warehouse_moves_shop_order_id_fkey FOREIGN KEY (shop_order_id) REFERENCES public.shop_orders(id) ON DELETE SET NULL;


--
-- Name: warehouse_sale_scans warehouse_sale_scans_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_sale_scans
    ADD CONSTRAINT warehouse_sale_scans_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: warehouse_scans warehouse_scans_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_scans
    ADD CONSTRAINT warehouse_scans_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: warehouse_stocktake_lines warehouse_stocktake_lines_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_stocktake_lines
    ADD CONSTRAINT warehouse_stocktake_lines_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.warehouse_items(id) ON DELETE CASCADE;


--
-- Name: warehouse_stocktake_lines warehouse_stocktake_lines_stocktake_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_stocktake_lines
    ADD CONSTRAINT warehouse_stocktake_lines_stocktake_id_fkey FOREIGN KEY (stocktake_id) REFERENCES public.warehouse_stocktakes(id) ON DELETE CASCADE;


--
-- Name: warehouse_stocktakes warehouse_stocktakes_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouse_stocktakes
    ADD CONSTRAINT warehouse_stocktakes_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: whatsapp_messages whatsapp_messages_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.whatsapp_messages
    ADD CONSTRAINT whatsapp_messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(id);


--
-- Name: whatsapp_pending_invoices whatsapp_pending_invoices_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.whatsapp_pending_invoices
    ADD CONSTRAINT whatsapp_pending_invoices_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: work_protocols work_protocols_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_protocols
    ADD CONSTRAINT work_protocols_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: work_protocols work_protocols_offer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_protocols
    ADD CONSTRAINT work_protocols_offer_id_fkey FOREIGN KEY (offer_id) REFERENCES public.sales_offers(id) ON DELETE SET NULL;


--
-- Name: zus_balances zus_balances_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_balances
    ADD CONSTRAINT zus_balances_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: zus_client_settings zus_client_settings_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_client_settings
    ADD CONSTRAINT zus_client_settings_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: zus_declarations zus_declarations_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_declarations
    ADD CONSTRAINT zus_declarations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: zus_declarations zus_declarations_payroll_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_declarations
    ADD CONSTRAINT zus_declarations_payroll_list_id_fkey FOREIGN KEY (payroll_list_id) REFERENCES public.payroll_lists(id) ON DELETE SET NULL;


--
-- Name: zus_months zus_months_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_months
    ADD CONSTRAINT zus_months_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: zus_registrations zus_registrations_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zus_registrations
    ADD CONSTRAINT zus_registrations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: system_settings Allow full access for service role; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow full access for service role" ON public.system_settings TO service_role USING (true) WITH CHECK (true);


--
-- Name: accounting_notes Service role full access on accounting_notes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on accounting_notes" ON public.accounting_notes TO service_role USING (true) WITH CHECK (true);


--
-- Name: accounting_profiles Service role full access on accounting_profiles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on accounting_profiles" ON public.accounting_profiles TO service_role USING (true) WITH CHECK (true);


--
-- Name: ai_document_analysis Service role full access on ai_document_analysis; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on ai_document_analysis" ON public.ai_document_analysis TO service_role USING (true) WITH CHECK (true);


--
-- Name: ai_interactions Service role full access on ai_interactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on ai_interactions" ON public.ai_interactions TO service_role USING (true) WITH CHECK (true);


--
-- Name: ai_phrase_stats Service role full access on ai_phrase_stats; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on ai_phrase_stats" ON public.ai_phrase_stats TO service_role USING (true) WITH CHECK (true);


--
-- Name: ai_settings Service role full access on ai_settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on ai_settings" ON public.ai_settings TO service_role USING (true) WITH CHECK (true);


--
-- Name: ai_suggestions Service role full access on ai_suggestions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on ai_suggestions" ON public.ai_suggestions TO service_role USING (true) WITH CHECK (true);


--
-- Name: bank_imports Service role full access on bank_imports; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on bank_imports" ON public.bank_imports TO service_role USING (true) WITH CHECK (true);


--
-- Name: bank_transactions Service role full access on bank_transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on bank_transactions" ON public.bank_transactions TO service_role USING (true) WITH CHECK (true);


--
-- Name: booking_appointments Service role full access on booking_appointments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on booking_appointments" ON public.booking_appointments TO service_role USING (true) WITH CHECK (true);


--
-- Name: booking_messages Service role full access on booking_messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on booking_messages" ON public.booking_messages TO service_role USING (true) WITH CHECK (true);


--
-- Name: booking_offers Service role full access on booking_offers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on booking_offers" ON public.booking_offers TO service_role USING (true) WITH CHECK (true);


--
-- Name: booking_resources Service role full access on booking_resources; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on booking_resources" ON public.booking_resources TO service_role USING (true) WITH CHECK (true);


--
-- Name: booking_services Service role full access on booking_services; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on booking_services" ON public.booking_services TO service_role USING (true) WITH CHECK (true);


--
-- Name: booking_settings Service role full access on booking_settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on booking_settings" ON public.booking_settings TO service_role USING (true) WITH CHECK (true);


--
-- Name: booking_waitlist Service role full access on booking_waitlist; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on booking_waitlist" ON public.booking_waitlist TO service_role USING (true) WITH CHECK (true);


--
-- Name: business_trips Service role full access on business_trips; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on business_trips" ON public.business_trips TO service_role USING (true) WITH CHECK (true);


--
-- Name: cash_register_reports Service role full access on cash_register_reports; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on cash_register_reports" ON public.cash_register_reports TO service_role USING (true) WITH CHECK (true);


--
-- Name: checklist_items Service role full access on checklist_items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on checklist_items" ON public.checklist_items TO service_role USING (true) WITH CHECK (true);


--
-- Name: cit_adjustments Service role full access on cit_adjustments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on cit_adjustments" ON public.cit_adjustments TO service_role USING (true) WITH CHECK (true);


--
-- Name: cit_settings Service role full access on cit_settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on cit_settings" ON public.cit_settings TO service_role USING (true) WITH CHECK (true);


--
-- Name: client_notifications Service role full access on client_notifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on client_notifications" ON public.client_notifications TO service_role USING (true) WITH CHECK (true);


--
-- Name: companies Service role full access on companies; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on companies" ON public.companies TO service_role USING (true) WITH CHECK (true);


--
-- Name: company_bank_accounts Service role full access on company_bank_accounts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on company_bank_accounts" ON public.company_bank_accounts TO service_role USING (true) WITH CHECK (true);


--
-- Name: company_cash_entries Service role full access on company_cash_entries; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on company_cash_entries" ON public.company_cash_entries TO service_role USING (true) WITH CHECK (true);


--
-- Name: company_contracts Service role full access on company_contracts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on company_contracts" ON public.company_contracts TO service_role USING (true) WITH CHECK (true);


--
-- Name: company_doc_folders Service role full access on company_doc_folders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on company_doc_folders" ON public.company_doc_folders TO service_role USING (true) WITH CHECK (true);


--
-- Name: company_phones Service role full access on company_phones; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on company_phones" ON public.company_phones TO service_role USING (true) WITH CHECK (true);


--
-- Name: company_users Service role full access on company_users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on company_users" ON public.company_users TO service_role USING (true) WITH CHECK (true);


--
-- Name: conversations Service role full access on conversations; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on conversations" ON public.conversations TO service_role USING (true) WITH CHECK (true);


--
-- Name: costing_kit_items Service role full access on costing_kit_items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on costing_kit_items" ON public.costing_kit_items TO service_role USING (true) WITH CHECK (true);


--
-- Name: costing_kits Service role full access on costing_kits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on costing_kits" ON public.costing_kits TO service_role USING (true) WITH CHECK (true);


--
-- Name: costing_material_purchases Service role full access on costing_material_purchases; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on costing_material_purchases" ON public.costing_material_purchases TO service_role USING (true) WITH CHECK (true);


--
-- Name: costing_materials Service role full access on costing_materials; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on costing_materials" ON public.costing_materials TO service_role USING (true) WITH CHECK (true);


--
-- Name: costing_purchase_links Service role full access on costing_purchase_links; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on costing_purchase_links" ON public.costing_purchase_links TO service_role USING (true) WITH CHECK (true);


--
-- Name: costing_purchase_scans Service role full access on costing_purchase_scans; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on costing_purchase_scans" ON public.costing_purchase_scans TO service_role USING (true) WITH CHECK (true);


--
-- Name: document_handovers Service role full access on document_handovers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on document_handovers" ON public.document_handovers TO service_role USING (true) WITH CHECK (true);


--
-- Name: expense_refund_payees Service role full access on expense_refund_payees; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on expense_refund_payees" ON public.expense_refund_payees TO service_role USING (true) WITH CHECK (true);


--
-- Name: faq_patterns Service role full access on faq_patterns; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on faq_patterns" ON public.faq_patterns TO service_role USING (true) WITH CHECK (true);


--
-- Name: fixed_asset_changes Service role full access on fixed_asset_changes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on fixed_asset_changes" ON public.fixed_asset_changes TO service_role USING (true) WITH CHECK (true);


--
-- Name: fixed_asset_skips Service role full access on fixed_asset_skips; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on fixed_asset_skips" ON public.fixed_asset_skips TO service_role USING (true) WITH CHECK (true);


--
-- Name: fixed_assets Service role full access on fixed_assets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on fixed_assets" ON public.fixed_assets TO service_role USING (true) WITH CHECK (true);


--
-- Name: gl_accounts Service role full access on gl_accounts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on gl_accounts" ON public.gl_accounts TO service_role USING (true) WITH CHECK (true);


--
-- Name: gl_entries Service role full access on gl_entries; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on gl_entries" ON public.gl_entries TO service_role USING (true) WITH CHECK (true);


--
-- Name: gl_fiscal_years Service role full access on gl_fiscal_years; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on gl_fiscal_years" ON public.gl_fiscal_years TO service_role USING (true) WITH CHECK (true);


--
-- Name: gl_jpk_settings Service role full access on gl_jpk_settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on gl_jpk_settings" ON public.gl_jpk_settings TO service_role USING (true) WITH CHECK (true);


--
-- Name: gl_lines Service role full access on gl_lines; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on gl_lines" ON public.gl_lines TO service_role USING (true) WITH CHECK (true);


--
-- Name: hr_contract_register Service role full access on hr_contract_register; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on hr_contract_register" ON public.hr_contract_register TO service_role USING (true) WITH CHECK (true);


--
-- Name: hr_contract_sign_reminders Service role full access on hr_contract_sign_reminders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on hr_contract_sign_reminders" ON public.hr_contract_sign_reminders TO service_role USING (true) WITH CHECK (true);


--
-- Name: hr_contract_templates Service role full access on hr_contract_templates; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on hr_contract_templates" ON public.hr_contract_templates TO service_role USING (true) WITH CHECK (true);


--
-- Name: integration_requests Service role full access on integration_requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on integration_requests" ON public.integration_requests TO service_role USING (true) WITH CHECK (true);


--
-- Name: intent_patterns Service role full access on intent_patterns; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on intent_patterns" ON public.intent_patterns TO service_role USING (true) WITH CHECK (true);


--
-- Name: intent_responses Service role full access on intent_responses; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on intent_responses" ON public.intent_responses TO service_role USING (true) WITH CHECK (true);


--
-- Name: intent_usage_logs Service role full access on intent_usage_logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on intent_usage_logs" ON public.intent_usage_logs TO service_role USING (true) WITH CHECK (true);


--
-- Name: invoice_counters Service role full access on invoice_counters; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on invoice_counters" ON public.invoice_counters TO service_role USING (true) WITH CHECK (true);


--
-- Name: invoice_emails Service role full access on invoice_emails; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on invoice_emails" ON public.invoice_emails TO service_role USING (true) WITH CHECK (true);


--
-- Name: invoice_line_allocations Service role full access on invoice_line_allocations; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on invoice_line_allocations" ON public.invoice_line_allocations TO service_role USING (true) WITH CHECK (true);


--
-- Name: invoice_products Service role full access on invoice_products; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on invoice_products" ON public.invoice_products TO service_role USING (true) WITH CHECK (true);


--
-- Name: invoice_scopes Service role full access on invoice_scopes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on invoice_scopes" ON public.invoice_scopes TO service_role USING (true) WITH CHECK (true);


--
-- Name: invoice_settings Service role full access on invoice_settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on invoice_settings" ON public.invoice_settings TO service_role USING (true) WITH CHECK (true);


--
-- Name: invoice_stores Service role full access on invoice_stores; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on invoice_stores" ON public.invoice_stores TO service_role USING (true) WITH CHECK (true);


--
-- Name: job_valuations Service role full access on job_valuations; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on job_valuations" ON public.job_valuations TO service_role USING (true) WITH CHECK (true);


--
-- Name: jpk_files Service role full access on jpk_files; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on jpk_files" ON public.jpk_files TO service_role USING (true) WITH CHECK (true);


--
-- Name: kpir_entries Service role full access on kpir_entries; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on kpir_entries" ON public.kpir_entries TO service_role USING (true) WITH CHECK (true);


--
-- Name: kpir_inventories Service role full access on kpir_inventories; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on kpir_inventories" ON public.kpir_inventories TO service_role USING (true) WITH CHECK (true);


--
-- Name: kpir_overrides Service role full access on kpir_overrides; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on kpir_overrides" ON public.kpir_overrides TO service_role USING (true) WITH CHECK (true);


--
-- Name: ksef_imported_invoices Service role full access on ksef_imported_invoices; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on ksef_imported_invoices" ON public.ksef_imported_invoices TO service_role USING (true) WITH CHECK (true);


--
-- Name: ksef_sync_runs Service role full access on ksef_sync_runs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on ksef_sync_runs" ON public.ksef_sync_runs TO service_role USING (true) WITH CHECK (true);


--
-- Name: leases Service role full access on leases; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on leases" ON public.leases TO service_role USING (true) WITH CHECK (true);


--
-- Name: message_templates Service role full access on message_templates; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on message_templates" ON public.message_templates TO service_role USING (true) WITH CHECK (true);


--
-- Name: mf_submissions Service role full access on mf_submissions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on mf_submissions" ON public.mf_submissions TO service_role USING (true) WITH CHECK (true);


--
-- Name: monthly_checklists Service role full access on monthly_checklists; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on monthly_checklists" ON public.monthly_checklists TO service_role USING (true) WITH CHECK (true);


--
-- Name: notification_history Service role full access on notification_history; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on notification_history" ON public.notification_history TO service_role USING (true) WITH CHECK (true);


--
-- Name: offer_costing_settings Service role full access on offer_costing_settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on offer_costing_settings" ON public.offer_costing_settings TO service_role USING (true) WITH CHECK (true);


--
-- Name: offer_item_synonyms Service role full access on offer_item_synonyms; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on offer_item_synonyms" ON public.offer_item_synonyms TO service_role USING (true) WITH CHECK (true);


--
-- Name: personal_access_grants Service role full access on personal_access_grants; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on personal_access_grants" ON public.personal_access_grants TO service_role USING (true) WITH CHECK (true);


--
-- Name: personal_accounts Service role full access on personal_accounts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on personal_accounts" ON public.personal_accounts TO service_role USING (true) WITH CHECK (true);


--
-- Name: personal_ai_usage Service role full access on personal_ai_usage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on personal_ai_usage" ON public.personal_ai_usage TO service_role USING (true) WITH CHECK (true);


--
-- Name: personal_plans Service role full access on personal_plans; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on personal_plans" ON public.personal_plans TO service_role USING (true) WITH CHECK (true);


--
-- Name: personal_tax_documents Service role full access on personal_tax_documents; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on personal_tax_documents" ON public.personal_tax_documents TO service_role USING (true) WITH CHECK (true);


--
-- Name: pit_settings Service role full access on pit_settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on pit_settings" ON public.pit_settings TO service_role USING (true) WITH CHECK (true);


--
-- Name: pkd_checks Service role full access on pkd_checks; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on pkd_checks" ON public.pkd_checks TO service_role USING (true) WITH CHECK (true);


--
-- Name: product_departments Service role full access on product_departments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on product_departments" ON public.product_departments TO service_role USING (true) WITH CHECK (true);


--
-- Name: project_budget_alerts Service role full access on project_budget_alerts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on project_budget_alerts" ON public.project_budget_alerts TO service_role USING (true) WITH CHECK (true);


--
-- Name: project_budget_assignments Service role full access on project_budget_assignments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on project_budget_assignments" ON public.project_budget_assignments TO service_role USING (true) WITH CHECK (true);


--
-- Name: project_budget_lines Service role full access on project_budget_lines; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on project_budget_lines" ON public.project_budget_lines TO service_role USING (true) WITH CHECK (true);


--
-- Name: project_diary_entries Service role full access on project_diary_entries; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on project_diary_entries" ON public.project_diary_entries TO service_role USING (true) WITH CHECK (true);


--
-- Name: public_tender_marks Service role full access on public_tender_marks; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on public_tender_marks" ON public.public_tender_marks TO service_role USING (true) WITH CHECK (true);


--
-- Name: public_tender_sync Service role full access on public_tender_sync; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on public_tender_sync" ON public.public_tender_sync TO service_role USING (true) WITH CHECK (true);


--
-- Name: public_tenders Service role full access on public_tenders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on public_tenders" ON public.public_tenders TO service_role USING (true) WITH CHECK (true);


--
-- Name: purchase_invoice_payments Service role full access on purchase_invoice_payments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on purchase_invoice_payments" ON public.purchase_invoice_payments TO service_role USING (true) WITH CHECK (true);


--
-- Name: received_delivery_note_lines Service role full access on received_delivery_note_lines; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on received_delivery_note_lines" ON public.received_delivery_note_lines TO service_role USING (true) WITH CHECK (true);


--
-- Name: received_delivery_notes Service role full access on received_delivery_notes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on received_delivery_notes" ON public.received_delivery_notes TO service_role USING (true) WITH CHECK (true);


--
-- Name: recurring_invoices Service role full access on recurring_invoices; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on recurring_invoices" ON public.recurring_invoices TO service_role USING (true) WITH CHECK (true);


--
-- Name: sales_invoice_items Service role full access on sales_invoice_items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on sales_invoice_items" ON public.sales_invoice_items TO service_role USING (true) WITH CHECK (true);


--
-- Name: sales_invoices Service role full access on sales_invoices; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on sales_invoices" ON public.sales_invoices TO service_role USING (true) WITH CHECK (true);


--
-- Name: sales_offers Service role full access on sales_offers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on sales_offers" ON public.sales_offers TO service_role USING (true) WITH CHECK (true);


--
-- Name: shop_connections Service role full access on shop_connections; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on shop_connections" ON public.shop_connections TO service_role USING (true) WITH CHECK (true);


--
-- Name: shop_orders Service role full access on shop_orders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on shop_orders" ON public.shop_orders TO service_role USING (true) WITH CHECK (true);


--
-- Name: shop_settlement_ops Service role full access on shop_settlement_ops; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on shop_settlement_ops" ON public.shop_settlement_ops TO service_role USING (true) WITH CHECK (true);


--
-- Name: site_work_entries Service role full access on site_work_entries; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on site_work_entries" ON public.site_work_entries TO service_role USING (true) WITH CHECK (true);


--
-- Name: site_worker_assignments Service role full access on site_worker_assignments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on site_worker_assignments" ON public.site_worker_assignments TO service_role USING (true) WITH CHECK (true);


--
-- Name: site_workers Service role full access on site_workers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on site_workers" ON public.site_workers TO service_role USING (true) WITH CHECK (true);


--
-- Name: supplier_prepaid_accounts Service role full access on supplier_prepaid_accounts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on supplier_prepaid_accounts" ON public.supplier_prepaid_accounts TO service_role USING (true) WITH CHECK (true);


--
-- Name: tax_advisors Service role full access on tax_advisors; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tax_advisors" ON public.tax_advisors TO service_role USING (true) WITH CHECK (true);


--
-- Name: tax_obligation_payments Service role full access on tax_obligation_payments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tax_obligation_payments" ON public.tax_obligation_payments TO service_role USING (true) WITH CHECK (true);


--
-- Name: tax_obligations Service role full access on tax_obligations; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tax_obligations" ON public.tax_obligations TO service_role USING (true) WITH CHECK (true);


--
-- Name: tax_obligations_summary Service role full access on tax_obligations_summary; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tax_obligations_summary" ON public.tax_obligations_summary TO service_role USING (true) WITH CHECK (true);


--
-- Name: tax_returns Service role full access on tax_returns; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tax_returns" ON public.tax_returns TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_appointments Service role full access on tire_appointments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_appointments" ON public.tire_appointments TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_charges Service role full access on tire_charges; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_charges" ON public.tire_charges TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_customers Service role full access on tire_customers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_customers" ON public.tire_customers TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_events Service role full access on tire_events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_events" ON public.tire_events TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_intake_drafts Service role full access on tire_intake_drafts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_intake_drafts" ON public.tire_intake_drafts TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_locations Service role full access on tire_locations; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_locations" ON public.tire_locations TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_messages Service role full access on tire_messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_messages" ON public.tire_messages TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_set_photos Service role full access on tire_set_photos; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_set_photos" ON public.tire_set_photos TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_sets Service role full access on tire_sets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_sets" ON public.tire_sets TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_settings Service role full access on tire_settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_settings" ON public.tire_settings TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_stays Service role full access on tire_stays; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_stays" ON public.tire_stays TO service_role USING (true) WITH CHECK (true);


--
-- Name: tire_vehicles Service role full access on tire_vehicles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on tire_vehicles" ON public.tire_vehicles TO service_role USING (true) WITH CHECK (true);


--
-- Name: user_notices Service role full access on user_notices; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on user_notices" ON public.user_notices TO service_role USING (true) WITH CHECK (true);


--
-- Name: users Service role full access on users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on users" ON public.users TO service_role USING (true) WITH CHECK (true);


--
-- Name: vehicle_events Service role full access on vehicle_events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on vehicle_events" ON public.vehicle_events TO service_role USING (true) WITH CHECK (true);


--
-- Name: vehicle_mileage_months Service role full access on vehicle_mileage_months; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on vehicle_mileage_months" ON public.vehicle_mileage_months TO service_role USING (true) WITH CHECK (true);


--
-- Name: vehicle_routes Service role full access on vehicle_routes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on vehicle_routes" ON public.vehicle_routes TO service_role USING (true) WITH CHECK (true);


--
-- Name: vehicle_trips Service role full access on vehicle_trips; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on vehicle_trips" ON public.vehicle_trips TO service_role USING (true) WITH CHECK (true);


--
-- Name: vehicles Service role full access on vehicles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on vehicles" ON public.vehicles TO service_role USING (true) WITH CHECK (true);


--
-- Name: visitor_chat_messages Service role full access on visitor_chat_messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on visitor_chat_messages" ON public.visitor_chat_messages TO service_role USING (true) WITH CHECK (true);


--
-- Name: visitor_leads Service role full access on visitor_leads; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on visitor_leads" ON public.visitor_leads TO service_role USING (true) WITH CHECK (true);


--
-- Name: warehouse_categories Service role full access on warehouse_categories; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on warehouse_categories" ON public.warehouse_categories TO service_role USING (true) WITH CHECK (true);


--
-- Name: warehouse_item_aliases Service role full access on warehouse_item_aliases; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on warehouse_item_aliases" ON public.warehouse_item_aliases TO service_role USING (true) WITH CHECK (true);


--
-- Name: warehouse_items Service role full access on warehouse_items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on warehouse_items" ON public.warehouse_items TO service_role USING (true) WITH CHECK (true);


--
-- Name: warehouse_moves Service role full access on warehouse_moves; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on warehouse_moves" ON public.warehouse_moves TO service_role USING (true) WITH CHECK (true);


--
-- Name: warehouse_sale_scans Service role full access on warehouse_sale_scans; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on warehouse_sale_scans" ON public.warehouse_sale_scans TO service_role USING (true) WITH CHECK (true);


--
-- Name: warehouse_scans Service role full access on warehouse_scans; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on warehouse_scans" ON public.warehouse_scans TO service_role USING (true) WITH CHECK (true);


--
-- Name: warehouse_stocktake_lines Service role full access on warehouse_stocktake_lines; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on warehouse_stocktake_lines" ON public.warehouse_stocktake_lines TO service_role USING (true) WITH CHECK (true);


--
-- Name: warehouse_stocktakes Service role full access on warehouse_stocktakes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role full access on warehouse_stocktakes" ON public.warehouse_stocktakes TO service_role USING (true) WITH CHECK (true);


--
-- Name: company_activity_log Service role on company_activity_log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role on company_activity_log" ON public.company_activity_log TO service_role USING (true) WITH CHECK (true);


--
-- Name: ai_suggestions Users can create ai_suggestions for their company; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create ai_suggestions for their company" ON public.ai_suggestions FOR INSERT TO authenticated WITH CHECK ((((user_id)::text = (auth.uid())::text) AND (company_id IN ( SELECT company_users.company_id
   FROM public.company_users
  WHERE (company_users.user_id = (auth.uid())::text)))));


--
-- Name: integration_requests Users can create integration requests for their company; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create integration requests for their company" ON public.integration_requests FOR INSERT TO authenticated WITH CHECK ((((user_id)::text = (auth.uid())::text) AND (company_id IN ( SELECT company_users.company_id
   FROM public.company_users
  WHERE (company_users.user_id = (auth.uid())::text)))));


--
-- Name: ai_suggestions Users can view ai_suggestions from their company; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view ai_suggestions from their company" ON public.ai_suggestions FOR SELECT TO authenticated USING ((company_id IN ( SELECT company_users.company_id
   FROM public.company_users
  WHERE (company_users.user_id = (auth.uid())::text))));


--
-- Name: integration_requests Users can view integration requests from their company; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view integration requests from their company" ON public.integration_requests FOR SELECT TO authenticated USING ((company_id IN ( SELECT company_users.company_id
   FROM public.company_users
  WHERE (company_users.user_id = (auth.uid())::text))));


--
-- Name: _tmp_ddl; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public._tmp_ddl ENABLE ROW LEVEL SECURITY;

--
-- Name: absences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.absences ENABLE ROW LEVEL SECURITY;

--
-- Name: accountant_referral_codes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.accountant_referral_codes ENABLE ROW LEVEL SECURITY;

--
-- Name: accounting_notes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.accounting_notes ENABLE ROW LEVEL SECURITY;

--
-- Name: accounting_profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.accounting_profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: activity_tab_catalog; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.activity_tab_catalog ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_answer_reviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_answer_reviews ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_assistant_answers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_assistant_answers ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_assistant_usage; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_assistant_usage ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_document_analysis; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_document_analysis ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_intent_patterns; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_intent_patterns ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_intent_patterns ai_intent_patterns_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ai_intent_patterns_all ON public.ai_intent_patterns TO service_role USING (true);


--
-- Name: ai_interactions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_interactions ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_interactions ai_interactions_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ai_interactions_all ON public.ai_interactions TO service_role USING (true);


--
-- Name: ai_phrase_stats; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_phrase_stats ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_phrase_stats ai_phrase_stats_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ai_phrase_stats_all ON public.ai_phrase_stats TO service_role USING (true);


--
-- Name: ai_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_settings ai_settings_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ai_settings_all ON public.ai_settings TO service_role USING (true);


--
-- Name: ai_suggestions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_suggestions ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_token_usage; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_token_usage ENABLE ROW LEVEL SECURITY;

--
-- Name: aml_client_cards; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.aml_client_cards ENABLE ROW LEVEL SECURITY;

--
-- Name: aml_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.aml_events ENABLE ROW LEVEL SECURITY;

--
-- Name: aml_office_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.aml_office_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: aml_persons; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.aml_persons ENABLE ROW LEVEL SECURITY;

--
-- Name: aml_reports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.aml_reports ENABLE ROW LEVEL SECURITY;

--
-- Name: aml_trainings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.aml_trainings ENABLE ROW LEVEL SECURITY;

--
-- Name: aml_tx_reviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.aml_tx_reviews ENABLE ROW LEVEL SECURITY;

--
-- Name: api_rate_hits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.api_rate_hits ENABLE ROW LEVEL SECURITY;

--
-- Name: approval_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.approval_events ENABLE ROW LEVEL SECURITY;

--
-- Name: approval_paths; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.approval_paths ENABLE ROW LEVEL SECURITY;

--
-- Name: archived_invoices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.archived_invoices ENABLE ROW LEVEL SECURITY;

--
-- Name: attendance_months; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.attendance_months ENABLE ROW LEVEL SECURITY;

--
-- Name: attendance_worker_documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.attendance_worker_documents ENABLE ROW LEVEL SECURITY;

--
-- Name: attendance_workers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.attendance_workers ENABLE ROW LEVEL SECURITY;

--
-- Name: auth_email_codes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.auth_email_codes ENABLE ROW LEVEL SECURITY;

--
-- Name: auth_login_failures; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.auth_login_failures ENABLE ROW LEVEL SECURITY;

--
-- Name: authority_inspections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.authority_inspections ENABLE ROW LEVEL SECURITY;

--
-- Name: bank_imports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bank_imports ENABLE ROW LEVEL SECURITY;

--
-- Name: bank_transactions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bank_transactions ENABLE ROW LEVEL SECURITY;

--
-- Name: booking_appointments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.booking_appointments ENABLE ROW LEVEL SECURITY;

--
-- Name: booking_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.booking_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: booking_offers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.booking_offers ENABLE ROW LEVEL SECURITY;

--
-- Name: booking_resources; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.booking_resources ENABLE ROW LEVEL SECURITY;

--
-- Name: booking_services; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.booking_services ENABLE ROW LEVEL SECURITY;

--
-- Name: booking_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.booking_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: booking_waitlist; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.booking_waitlist ENABLE ROW LEVEL SECURITY;

--
-- Name: business_trip_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.business_trip_items ENABLE ROW LEVEL SECURITY;

--
-- Name: business_trips; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.business_trips ENABLE ROW LEVEL SECURITY;

--
-- Name: calendar_connections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.calendar_connections ENABLE ROW LEVEL SECURITY;

--
-- Name: calendar_imported_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.calendar_imported_events ENABLE ROW LEVEL SECURITY;

--
-- Name: calendar_task_done; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.calendar_task_done ENABLE ROW LEVEL SECURITY;

--
-- Name: cash_register_reports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.cash_register_reports ENABLE ROW LEVEL SECURITY;

--
-- Name: checklist_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.checklist_items ENABLE ROW LEVEL SECURITY;

--
-- Name: cit_adjustments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.cit_adjustments ENABLE ROW LEVEL SECURITY;

--
-- Name: cit_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.cit_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: client_notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.client_notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: comm_company_packages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.comm_company_packages ENABLE ROW LEVEL SECURITY;

--
-- Name: comm_ledger; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.comm_ledger ENABLE ROW LEVEL SECURITY;

--
-- Name: comm_packages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.comm_packages ENABLE ROW LEVEL SECURITY;

--
-- Name: comm_plans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.comm_plans ENABLE ROW LEVEL SECURITY;

--
-- Name: comm_rates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.comm_rates ENABLE ROW LEVEL SECURITY;

--
-- Name: comm_topup_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.comm_topup_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: comm_wallets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.comm_wallets ENABLE ROW LEVEL SECURITY;

--
-- Name: companies; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;

--
-- Name: company_access_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_access_events ENABLE ROW LEVEL SECURITY;

--
-- Name: company_activity_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_activity_log ENABLE ROW LEVEL SECURITY;

--
-- Name: company_admin_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_admin_events ENABLE ROW LEVEL SECURITY;

--
-- Name: company_bank_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_bank_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: company_cash_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_cash_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: company_contracts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_contracts ENABLE ROW LEVEL SECURITY;

--
-- Name: company_custom_roles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_custom_roles ENABLE ROW LEVEL SECURITY;

--
-- Name: company_doc_folders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_doc_folders ENABLE ROW LEVEL SECURITY;

--
-- Name: company_file_transfer; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_file_transfer ENABLE ROW LEVEL SECURITY;

--
-- Name: company_financing; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_financing ENABLE ROW LEVEL SECURITY;

--
-- Name: company_financing_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_financing_files ENABLE ROW LEVEL SECURITY;

--
-- Name: company_grants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_grants ENABLE ROW LEVEL SECURITY;

--
-- Name: company_invitations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_invitations ENABLE ROW LEVEL SECURITY;

--
-- Name: company_licenses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_licenses ENABLE ROW LEVEL SECURITY;

--
-- Name: company_onboarding; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_onboarding ENABLE ROW LEVEL SECURITY;

--
-- Name: company_phones; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_phones ENABLE ROW LEVEL SECURITY;

--
-- Name: company_stamp_uses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_stamp_uses ENABLE ROW LEVEL SECURITY;

--
-- Name: company_stamps; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_stamps ENABLE ROW LEVEL SECURITY;

--
-- Name: company_users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.company_users ENABLE ROW LEVEL SECURITY;

--
-- Name: contractor_payment_terms; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.contractor_payment_terms ENABLE ROW LEVEL SECURITY;

--
-- Name: conversations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;

--
-- Name: costing_kit_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.costing_kit_items ENABLE ROW LEVEL SECURITY;

--
-- Name: costing_kits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.costing_kits ENABLE ROW LEVEL SECURITY;

--
-- Name: costing_material_purchases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.costing_material_purchases ENABLE ROW LEVEL SECURITY;

--
-- Name: costing_materials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.costing_materials ENABLE ROW LEVEL SECURITY;

--
-- Name: costing_purchase_links; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.costing_purchase_links ENABLE ROW LEVEL SECURITY;

--
-- Name: costing_purchase_scans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.costing_purchase_scans ENABLE ROW LEVEL SECURITY;

--
-- Name: customer_comm_channels; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.customer_comm_channels ENABLE ROW LEVEL SECURITY;

--
-- Name: customer_comm_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.customer_comm_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: customer_contacts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.customer_contacts ENABLE ROW LEVEL SECURITY;

--
-- Name: customer_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.customer_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: customer_msg_templates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.customer_msg_templates ENABLE ROW LEVEL SECURITY;

--
-- Name: customer_shared_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.customer_shared_files ENABLE ROW LEVEL SECURITY;

--
-- Name: demo_leads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.demo_leads ENABLE ROW LEVEL SECURITY;

--
-- Name: document_handovers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.document_handovers ENABLE ROW LEVEL SECURITY;

--
-- Name: document_status_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.document_status_history ENABLE ROW LEVEL SECURITY;

--
-- Name: documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

--
-- Name: email_inbound_blocked; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_inbound_blocked ENABLE ROW LEVEL SECURITY;

--
-- Name: email_inbound_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_inbound_log ENABLE ROW LEVEL SECURITY;

--
-- Name: email_signatures; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_signatures ENABLE ROW LEVEL SECURITY;

--
-- Name: employees; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;

--
-- Name: employment_contracts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.employment_contracts ENABLE ROW LEVEL SECURITY;

--
-- Name: equipment_inspections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.equipment_inspections ENABLE ROW LEVEL SECURITY;

--
-- Name: expense_refund_payees; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.expense_refund_payees ENABLE ROW LEVEL SECURITY;

--
-- Name: faq_patterns; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.faq_patterns ENABLE ROW LEVEL SECURITY;

--
-- Name: fixed_asset_changes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fixed_asset_changes ENABLE ROW LEVEL SECURITY;

--
-- Name: fixed_asset_skips; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fixed_asset_skips ENABLE ROW LEVEL SECURITY;

--
-- Name: fixed_assets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fixed_assets ENABLE ROW LEVEL SECURITY;

--
-- Name: gl_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gl_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: gl_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gl_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: gl_fiscal_years; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gl_fiscal_years ENABLE ROW LEVEL SECURITY;

--
-- Name: gl_jpk_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gl_jpk_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: gl_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gl_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_alerts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_alerts ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_contract_register; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_contract_register ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_contract_sign_reminders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_contract_sign_reminders ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_contract_templates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_contract_templates ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_documents ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_payroll_recon_imports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_payroll_recon_imports ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_payroll_recon_marks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_payroll_recon_marks ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_postings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_postings ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_required_documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_required_documents ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_timesheet_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_timesheet_events ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_timesheets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_timesheets ENABLE ROW LEVEL SECURITY;

--
-- Name: hr_work_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.hr_work_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: insurance_history_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.insurance_history_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: insurance_periods; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.insurance_periods ENABLE ROW LEVEL SECURITY;

--
-- Name: insurance_policies; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.insurance_policies ENABLE ROW LEVEL SECURITY;

--
-- Name: integration_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.integration_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: intent_patterns; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.intent_patterns ENABLE ROW LEVEL SECURITY;

--
-- Name: intent_responses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.intent_responses ENABLE ROW LEVEL SECURITY;

--
-- Name: intent_usage_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.intent_usage_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: investor_flows; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.investor_flows ENABLE ROW LEVEL SECURITY;

--
-- Name: investor_stakes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.investor_stakes ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_categories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_categories ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_contractors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_contractors ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_counters; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_counters ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_deductions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_deductions ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_emails; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_emails ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_line_allocations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_line_allocations ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_numbering_checks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_numbering_checks ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_numbering_dismissed; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_numbering_dismissed ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_print_logos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_print_logos ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_products; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_products ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_relations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_relations ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_scopes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_scopes ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_stores; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_stores ENABLE ROW LEVEL SECURITY;

--
-- Name: job_valuations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.job_valuations ENABLE ROW LEVEL SECURITY;

--
-- Name: jpk_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jpk_files ENABLE ROW LEVEL SECURITY;

--
-- Name: kpir_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kpir_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: kpir_inventories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kpir_inventories ENABLE ROW LEVEL SECURITY;

--
-- Name: kpir_overrides; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kpir_overrides ENABLE ROW LEVEL SECURITY;

--
-- Name: ksef_auth_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ksef_auth_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: ksef_credentials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ksef_credentials ENABLE ROW LEVEL SECURITY;

--
-- Name: ksef_error_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ksef_error_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: ksef_imported_invoices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ksef_imported_invoices ENABLE ROW LEVEL SECURITY;

--
-- Name: ksef_integrations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ksef_integrations ENABLE ROW LEVEL SECURITY;

--
-- Name: ksef_send_passes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ksef_send_passes ENABLE ROW LEVEL SECURITY;

--
-- Name: ksef_sync_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ksef_sync_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: ksef_xml_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ksef_xml_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: late_document_alerts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.late_document_alerts ENABLE ROW LEVEL SECURITY;

--
-- Name: leases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.leases ENABLE ROW LEVEL SECURITY;

--
-- Name: legal_params; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.legal_params ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_account_hidden; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mail_account_hidden ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_account_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mail_account_members ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mail_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_misk_inbox_access; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mail_misk_inbox_access ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_user_prefs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mail_user_prefs ENABLE ROW LEVEL SECURITY;

--
-- Name: message_attachments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.message_attachments ENABLE ROW LEVEL SECURITY;

--
-- Name: message_signatures; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.message_signatures ENABLE ROW LEVEL SECURITY;

--
-- Name: message_templates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.message_templates ENABLE ROW LEVEL SECURITY;

--
-- Name: message_thread_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.message_thread_members ENABLE ROW LEVEL SECURITY;

--
-- Name: message_threads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.message_threads ENABLE ROW LEVEL SECURITY;

--
-- Name: messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

--
-- Name: mf_submissions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mf_submissions ENABLE ROW LEVEL SECURITY;

--
-- Name: misk_applied_migrations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.misk_applied_migrations ENABLE ROW LEVEL SECURITY;

--
-- Name: misk_invoice_deliveries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.misk_invoice_deliveries ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_action_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_action_log ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_anomaly_dismissed; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_anomaly_dismissed ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_chat_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_chat_history ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_conversations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_conversations ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_document_decisions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_document_decisions ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_help_bubble; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_help_bubble ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_knowledge; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_knowledge ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_learned_patterns; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_learned_patterns ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_learning_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_learning_events ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_reminders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_reminders ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_suggestions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_suggestions ENABLE ROW LEVEL SECURITY;

--
-- Name: miska_user_prefs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.miska_user_prefs ENABLE ROW LEVEL SECURITY;

--
-- Name: month_closing_changes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.month_closing_changes ENABLE ROW LEVEL SECURITY;

--
-- Name: month_closings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.month_closings ENABLE ROW LEVEL SECURITY;

--
-- Name: monthly_checklists; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.monthly_checklists ENABLE ROW LEVEL SECURITY;

--
-- Name: notification_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notification_history ENABLE ROW LEVEL SECURITY;

--
-- Name: offer_costing_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.offer_costing_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: offer_item_synonyms; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.offer_item_synonyms ENABLE ROW LEVEL SECURITY;

--
-- Name: office_client_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.office_client_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: office_commission_offices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.office_commission_offices ENABLE ROW LEVEL SECURITY;

--
-- Name: office_commissions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.office_commissions ENABLE ROW LEVEL SECURITY;

--
-- Name: office_saved_views; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.office_saved_views ENABLE ROW LEVEL SECURITY;

--
-- Name: office_staff_rates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.office_staff_rates ENABLE ROW LEVEL SECURITY;

--
-- Name: office_status_marks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.office_status_marks ENABLE ROW LEVEL SECURITY;

--
-- Name: office_time_auto; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.office_time_auto ENABLE ROW LEVEL SECURITY;

--
-- Name: office_time_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.office_time_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: office_time_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.office_time_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: onboarding_need_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.onboarding_need_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: payroll_ai_validations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payroll_ai_validations ENABLE ROW LEVEL SECURITY;

--
-- Name: payroll_audit_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payroll_audit_log ENABLE ROW LEVEL SECURITY;

--
-- Name: payroll_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payroll_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: payroll_lists; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payroll_lists ENABLE ROW LEVEL SECURITY;

--
-- Name: person_overlap_scans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.person_overlap_scans ENABLE ROW LEVEL SECURITY;

--
-- Name: person_overlaps; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.person_overlaps ENABLE ROW LEVEL SECURITY;

--
-- Name: personal_access_grants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.personal_access_grants ENABLE ROW LEVEL SECURITY;

--
-- Name: personal_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.personal_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: personal_ai_usage; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.personal_ai_usage ENABLE ROW LEVEL SECURITY;

--
-- Name: personal_plans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.personal_plans ENABLE ROW LEVEL SECURITY;

--
-- Name: personal_tax_documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.personal_tax_documents ENABLE ROW LEVEL SECURITY;

--
-- Name: phone_claims; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.phone_claims ENABLE ROW LEVEL SECURITY;

--
-- Name: phone_demo_backup_266; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.phone_demo_backup_266 ENABLE ROW LEVEL SECURITY;

--
-- Name: phone_verifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.phone_verifications ENABLE ROW LEVEL SECURITY;

--
-- Name: pit_declarations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pit_declarations ENABLE ROW LEVEL SECURITY;

--
-- Name: pit_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pit_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: pkd_checks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pkd_checks ENABLE ROW LEVEL SECURITY;

--
-- Name: planned_absences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.planned_absences ENABLE ROW LEVEL SECURITY;

--
-- Name: privacy_consents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.privacy_consents ENABLE ROW LEVEL SECURITY;

--
-- Name: product_departments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.product_departments ENABLE ROW LEVEL SECURITY;

--
-- Name: project_budget_alerts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_budget_alerts ENABLE ROW LEVEL SECURITY;

--
-- Name: project_budget_assignments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_budget_assignments ENABLE ROW LEVEL SECURITY;

--
-- Name: project_budget_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_budget_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: project_contracts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_contracts ENABLE ROW LEVEL SECURITY;

--
-- Name: project_diary_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_diary_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: project_expenses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_expenses ENABLE ROW LEVEL SECURITY;

--
-- Name: projects; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

--
-- Name: protocol_project_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.protocol_project_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: protocol_writer_offers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.protocol_writer_offers ENABLE ROW LEVEL SECURITY;

--
-- Name: protocol_writer_projects; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.protocol_writer_projects ENABLE ROW LEVEL SECURITY;

--
-- Name: protocol_writers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.protocol_writers ENABLE ROW LEVEL SECURITY;

--
-- Name: public_tender_marks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.public_tender_marks ENABLE ROW LEVEL SECURITY;

--
-- Name: public_tender_sync; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.public_tender_sync ENABLE ROW LEVEL SECURITY;

--
-- Name: public_tenders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.public_tenders ENABLE ROW LEVEL SECURITY;

--
-- Name: purchase_invoice_payments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.purchase_invoice_payments ENABLE ROW LEVEL SECURITY;

--
-- Name: purchase_notices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.purchase_notices ENABLE ROW LEVEL SECURITY;

--
-- Name: push_subscriptions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

--
-- Name: received_delivery_note_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.received_delivery_note_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: received_delivery_notes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.received_delivery_notes ENABLE ROW LEVEL SECURITY;

--
-- Name: record_comments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.record_comments ENABLE ROW LEVEL SECURITY;

--
-- Name: recurring_invoices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.recurring_invoices ENABLE ROW LEVEL SECURITY;

--
-- Name: referral_codes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;

--
-- Name: referral_commissions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.referral_commissions ENABLE ROW LEVEL SECURITY;

--
-- Name: referral_invoice_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.referral_invoice_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: referrals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;

--
-- Name: sales_invoice_attachments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sales_invoice_attachments ENABLE ROW LEVEL SECURITY;

--
-- Name: sales_invoice_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sales_invoice_items ENABLE ROW LEVEL SECURITY;

--
-- Name: sales_invoice_payments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sales_invoice_payments ENABLE ROW LEVEL SECURITY;

--
-- Name: sales_invoices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sales_invoices ENABLE ROW LEVEL SECURITY;

--
-- Name: sales_offers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sales_offers ENABLE ROW LEVEL SECURITY;

--
-- Name: shop_connections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.shop_connections ENABLE ROW LEVEL SECURITY;

--
-- Name: shop_orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.shop_orders ENABLE ROW LEVEL SECURITY;

--
-- Name: shop_settlement_ops; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.shop_settlement_ops ENABLE ROW LEVEL SECURITY;

--
-- Name: site_protocols; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.site_protocols ENABLE ROW LEVEL SECURITY;

--
-- Name: site_work_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.site_work_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: site_worker_assignments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.site_worker_assignments ENABLE ROW LEVEL SECURITY;

--
-- Name: site_workers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.site_workers ENABLE ROW LEVEL SECURITY;

--
-- Name: supplier_prepaid_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.supplier_prepaid_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: system_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: tax_advisors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tax_advisors ENABLE ROW LEVEL SECURITY;

--
-- Name: tax_obligation_payments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tax_obligation_payments ENABLE ROW LEVEL SECURITY;

--
-- Name: tax_obligation_templates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tax_obligation_templates ENABLE ROW LEVEL SECURITY;

--
-- Name: tax_obligations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tax_obligations ENABLE ROW LEVEL SECURITY;

--
-- Name: tax_obligations_summary; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tax_obligations_summary ENABLE ROW LEVEL SECURITY;

--
-- Name: tax_returns; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tax_returns ENABLE ROW LEVEL SECURITY;

--
-- Name: timesheets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.timesheets ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_appointments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_appointments ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_charges; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_charges ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_customers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_customers ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_events ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_intake_drafts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_intake_drafts ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_locations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_locations ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_set_photos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_set_photos ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_sets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_sets ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_stays; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_stays ENABLE ROW LEVEL SECURITY;

--
-- Name: tire_vehicles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tire_vehicles ENABLE ROW LEVEL SECURITY;

--
-- Name: ui_translations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ui_translations ENABLE ROW LEVEL SECURITY;

--
-- Name: usage_pricing; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.usage_pricing ENABLE ROW LEVEL SECURITY;

--
-- Name: user_accountants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_accountants ENABLE ROW LEVEL SECURITY;

--
-- Name: user_action_daily; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_action_daily ENABLE ROW LEVEL SECURITY;

--
-- Name: user_activity_daily; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_activity_daily ENABLE ROW LEVEL SECURITY;

--
-- Name: user_error_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_error_events ENABLE ROW LEVEL SECURITY;

--
-- Name: user_login_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_login_events ENABLE ROW LEVEL SECURITY;

--
-- Name: user_notices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_notices ENABLE ROW LEVEL SECURITY;

--
-- Name: users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

--
-- Name: ksef_error_logs users_can_insert_own_ksef_errors; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_can_insert_own_ksef_errors ON public.ksef_error_logs FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: ksef_error_logs users_can_update_own_ksef_errors; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_can_update_own_ksef_errors ON public.ksef_error_logs FOR UPDATE USING ((auth.uid() = user_id));


--
-- Name: ksef_error_logs users_can_view_own_ksef_errors; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_can_view_own_ksef_errors ON public.ksef_error_logs FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: value_survey; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.value_survey ENABLE ROW LEVEL SECURITY;

--
-- Name: value_survey_ai_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.value_survey_ai_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: vehicle_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.vehicle_events ENABLE ROW LEVEL SECURITY;

--
-- Name: vehicle_mileage_months; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.vehicle_mileage_months ENABLE ROW LEVEL SECURITY;

--
-- Name: vehicle_routes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.vehicle_routes ENABLE ROW LEVEL SECURITY;

--
-- Name: vehicle_trips; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.vehicle_trips ENABLE ROW LEVEL SECURITY;

--
-- Name: vehicles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;

--
-- Name: visitor_chat_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.visitor_chat_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: visitor_leads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.visitor_leads ENABLE ROW LEVEL SECURITY;

--
-- Name: voice_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.voice_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: warehouse_categories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.warehouse_categories ENABLE ROW LEVEL SECURITY;

--
-- Name: warehouse_item_aliases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.warehouse_item_aliases ENABLE ROW LEVEL SECURITY;

--
-- Name: warehouse_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.warehouse_items ENABLE ROW LEVEL SECURITY;

--
-- Name: warehouse_moves; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.warehouse_moves ENABLE ROW LEVEL SECURITY;

--
-- Name: warehouse_sale_scans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.warehouse_sale_scans ENABLE ROW LEVEL SECURITY;

--
-- Name: warehouse_scans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.warehouse_scans ENABLE ROW LEVEL SECURITY;

--
-- Name: warehouse_stocktake_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.warehouse_stocktake_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: warehouse_stocktakes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.warehouse_stocktakes ENABLE ROW LEVEL SECURITY;

--
-- Name: whatsapp_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.whatsapp_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: whatsapp_pending_invoices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.whatsapp_pending_invoices ENABLE ROW LEVEL SECURITY;

--
-- Name: work_protocols; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.work_protocols ENABLE ROW LEVEL SECURITY;

--
-- Name: zus_balances; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.zus_balances ENABLE ROW LEVEL SECURITY;

--
-- Name: zus_client_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.zus_client_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: zus_declarations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.zus_declarations ENABLE ROW LEVEL SECURITY;

--
-- Name: zus_months; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.zus_months ENABLE ROW LEVEL SECURITY;

--
-- Name: zus_registrations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.zus_registrations ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: FUNCTION comm_package_return(p_take_key text, p_return_key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.comm_package_return(p_take_key text, p_return_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.comm_package_return(p_take_key text, p_return_key text) TO service_role;


--
-- Name: FUNCTION comm_package_take(p_company text, p_channel text, p_category text, p_units integer, p_key text, p_message_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.comm_package_take(p_company text, p_channel text, p_category text, p_units integer, p_key text, p_message_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.comm_package_take(p_company text, p_channel text, p_category text, p_units integer, p_key text, p_message_id uuid) TO service_role;


--
-- Name: FUNCTION comm_wallet_apply(p_company text, p_currency text, p_amount numeric, p_kind text, p_key text, p_allow_negative boolean, p_check_limits boolean, p_message_id uuid, p_package_id uuid, p_meta jsonb, p_note text, p_created_by text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.comm_wallet_apply(p_company text, p_currency text, p_amount numeric, p_kind text, p_key text, p_allow_negative boolean, p_check_limits boolean, p_message_id uuid, p_package_id uuid, p_meta jsonb, p_note text, p_created_by text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.comm_wallet_apply(p_company text, p_currency text, p_amount numeric, p_kind text, p_key text, p_allow_negative boolean, p_check_limits boolean, p_message_id uuid, p_package_id uuid, p_meta jsonb, p_note text, p_created_by text) TO service_role;


--
-- Name: FUNCTION company_data_footprint(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.company_data_footprint() FROM PUBLIC;
GRANT ALL ON FUNCTION public.company_data_footprint() TO service_role;


--
-- Name: FUNCTION company_data_size(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.company_data_size() FROM PUBLIC;
GRANT ALL ON FUNCTION public.company_data_size() TO service_role;


--
-- Name: FUNCTION company_storage_bytes(p_company text, p_until timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.company_storage_bytes(p_company text, p_until timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.company_storage_bytes(p_company text, p_until timestamp with time zone) TO service_role;


--
-- Name: FUNCTION fa_sale_date(xml text, fallback date); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.fa_sale_date(xml text, fallback date) TO anon;
GRANT ALL ON FUNCTION public.fa_sale_date(xml text, fallback date) TO authenticated;
GRANT ALL ON FUNCTION public.fa_sale_date(xml text, fallback date) TO service_role;


--
-- Name: FUNCTION increment_referral_uses(code_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.increment_referral_uses(code_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.increment_referral_uses(code_id uuid) TO service_role;


--
-- Name: FUNCTION ksef_invoice_default_store(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ksef_invoice_default_store() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ksef_invoice_default_store() TO service_role;


--
-- Name: FUNCTION ksef_invoice_set_sale_date(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.ksef_invoice_set_sale_date() TO anon;
GRANT ALL ON FUNCTION public.ksef_invoice_set_sale_date() TO authenticated;
GRANT ALL ON FUNCTION public.ksef_invoice_set_sale_date() TO service_role;


--
-- Name: FUNCTION misk_activity_capture(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.misk_activity_capture() FROM PUBLIC;
GRANT ALL ON FUNCTION public.misk_activity_capture() TO service_role;


--
-- Name: FUNCTION misk_activity_strip(d jsonb, OUT kept jsonb, OUT removed text[]); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.misk_activity_strip(d jsonb, OUT kept jsonb, OUT removed text[]) TO anon;
GRANT ALL ON FUNCTION public.misk_activity_strip(d jsonb, OUT kept jsonb, OUT removed text[]) TO authenticated;
GRANT ALL ON FUNCTION public.misk_activity_strip(d jsonb, OUT kept jsonb, OUT removed text[]) TO service_role;


--
-- Name: FUNCTION misk_phone_key(p text); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.misk_phone_key(p text) TO anon;
GRANT ALL ON FUNCTION public.misk_phone_key(p text) TO authenticated;
GRANT ALL ON FUNCTION public.misk_phone_key(p text) TO service_role;


--
-- Name: FUNCTION misk_private_purchase_not_booked(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.misk_private_purchase_not_booked() FROM PUBLIC;
GRANT ALL ON FUNCTION public.misk_private_purchase_not_booked() TO service_role;


--
-- Name: FUNCTION misk_replace_invoice_items(p_invoice_id uuid, p_items jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.misk_replace_invoice_items(p_invoice_id uuid, p_items jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.misk_replace_invoice_items(p_invoice_id uuid, p_items jsonb) TO service_role;


--
-- Name: FUNCTION misk_undo_ops(p_ops text[], p_actor text, p_company text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.misk_undo_ops(p_ops text[], p_actor text, p_company text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.misk_undo_ops(p_ops text[], p_actor text, p_company text) TO service_role;


--
-- Name: FUNCTION misk_users_phone_guard(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.misk_users_phone_guard() TO anon;
GRANT ALL ON FUNCTION public.misk_users_phone_guard() TO authenticated;
GRANT ALL ON FUNCTION public.misk_users_phone_guard() TO service_role;


--
-- Name: FUNCTION miska_learning_category(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.miska_learning_category() TO anon;
GRANT ALL ON FUNCTION public.miska_learning_category() TO authenticated;
GRANT ALL ON FUNCTION public.miska_learning_category() TO service_role;


--
-- Name: FUNCTION miska_refresh_learned_patterns(p_min_companies integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.miska_refresh_learned_patterns(p_min_companies integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.miska_refresh_learned_patterns(p_min_companies integer) TO service_role;


--
-- Name: FUNCTION next_invoice_number(p_company_id text, p_series text, p_period text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.next_invoice_number(p_company_id text, p_series text, p_period text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.next_invoice_number(p_company_id text, p_series text, p_period text) TO service_role;


--
-- Name: FUNCTION office_document_counters(company_ids text[], d_from date, d_to date); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date) TO service_role;
GRANT ALL ON FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date) TO anon;
GRANT ALL ON FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date) TO authenticated;


--
-- Name: FUNCTION office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) TO service_role;
GRANT ALL ON FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) TO anon;
GRANT ALL ON FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) TO authenticated;


--
-- Name: FUNCTION office_year_revenue(company_ids text[], d_from date, d_to date); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.office_year_revenue(company_ids text[], d_from date, d_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.office_year_revenue(company_ids text[], d_from date, d_to date) TO service_role;


--
-- Name: FUNCTION record_file_transfer(p_company text, p_kind text, p_bytes bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.record_file_transfer(p_company text, p_kind text, p_bytes bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.record_file_transfer(p_company text, p_kind text, p_bytes bigint) TO service_role;


--
-- Name: FUNCTION update_system_settings_updated_at(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.update_system_settings_updated_at() FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_system_settings_updated_at() TO service_role;
GRANT ALL ON FUNCTION public.update_system_settings_updated_at() TO anon;
GRANT ALL ON FUNCTION public.update_system_settings_updated_at() TO authenticated;


--
-- Name: FUNCTION update_updated_at_column(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_updated_at_column() TO service_role;
GRANT ALL ON FUNCTION public.update_updated_at_column() TO anon;
GRANT ALL ON FUNCTION public.update_updated_at_column() TO authenticated;


--
-- Name: FUNCTION user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer) TO service_role;
GRANT ALL ON FUNCTION public.user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer) TO anon;
GRANT ALL ON FUNCTION public.user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer) TO authenticated;


--
-- Name: FUNCTION user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) TO service_role;
GRANT ALL ON FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) TO anon;
GRANT ALL ON FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) TO authenticated;


--
-- Name: TABLE value_survey; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.value_survey TO service_role;


--
-- Name: FUNCTION value_survey_add_seconds(p_user text, p_company text, p_mode text, p_seconds integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.value_survey_add_seconds(p_user text, p_company text, p_mode text, p_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.value_survey_add_seconds(p_user text, p_company text, p_mode text, p_seconds integer) TO service_role;


--
-- Name: FUNCTION whatsapp_pending_cleanup_document(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.whatsapp_pending_cleanup_document() FROM PUBLIC;
GRANT ALL ON FUNCTION public.whatsapp_pending_cleanup_document() TO service_role;


--
-- Name: FUNCTION whatsapp_pending_cleanup_sales_invoice(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.whatsapp_pending_cleanup_sales_invoice() FROM PUBLIC;
GRANT ALL ON FUNCTION public.whatsapp_pending_cleanup_sales_invoice() TO service_role;


--
-- Name: TABLE _tmp_ddl; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public._tmp_ddl TO service_role;


--
-- Name: TABLE absences; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.absences TO service_role;


--
-- Name: TABLE accountant_referral_codes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.accountant_referral_codes TO service_role;


--
-- Name: TABLE accounting_notes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.accounting_notes TO service_role;


--
-- Name: TABLE accounting_profiles; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.accounting_profiles TO service_role;


--
-- Name: TABLE activity_tab_catalog; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.activity_tab_catalog TO service_role;


--
-- Name: TABLE ai_answer_reviews; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_answer_reviews TO service_role;


--
-- Name: TABLE ai_assistant_answers; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_assistant_answers TO service_role;


--
-- Name: TABLE ai_assistant_usage; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_assistant_usage TO service_role;


--
-- Name: TABLE ai_document_analysis; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_document_analysis TO service_role;


--
-- Name: TABLE ai_intent_patterns; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_intent_patterns TO service_role;


--
-- Name: TABLE ai_interactions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_interactions TO service_role;


--
-- Name: TABLE ai_phrase_stats; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_phrase_stats TO service_role;


--
-- Name: TABLE ai_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_settings TO service_role;


--
-- Name: TABLE ai_suggestions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_suggestions TO service_role;


--
-- Name: TABLE ai_token_usage; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_token_usage TO service_role;


--
-- Name: TABLE aml_client_cards; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.aml_client_cards TO service_role;


--
-- Name: TABLE aml_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.aml_events TO service_role;


--
-- Name: TABLE aml_office_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.aml_office_settings TO service_role;


--
-- Name: TABLE aml_persons; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.aml_persons TO service_role;


--
-- Name: TABLE aml_reports; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.aml_reports TO service_role;


--
-- Name: TABLE aml_trainings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.aml_trainings TO service_role;


--
-- Name: TABLE aml_tx_reviews; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.aml_tx_reviews TO service_role;


--
-- Name: TABLE api_rate_hits; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.api_rate_hits TO service_role;


--
-- Name: SEQUENCE api_rate_hits_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.api_rate_hits_id_seq TO service_role;


--
-- Name: TABLE approval_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.approval_events TO service_role;


--
-- Name: TABLE approval_paths; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.approval_paths TO service_role;


--
-- Name: TABLE archived_invoices; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.archived_invoices TO service_role;


--
-- Name: TABLE attendance_months; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.attendance_months TO service_role;


--
-- Name: TABLE attendance_worker_documents; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.attendance_worker_documents TO service_role;


--
-- Name: TABLE attendance_workers; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.attendance_workers TO service_role;


--
-- Name: TABLE auth_email_codes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.auth_email_codes TO service_role;


--
-- Name: TABLE auth_login_failures; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.auth_login_failures TO service_role;


--
-- Name: SEQUENCE auth_login_failures_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.auth_login_failures_id_seq TO service_role;


--
-- Name: TABLE authority_inspections; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.authority_inspections TO service_role;


--
-- Name: TABLE bank_imports; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.bank_imports TO service_role;


--
-- Name: TABLE bank_transactions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.bank_transactions TO service_role;


--
-- Name: TABLE booking_appointments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.booking_appointments TO service_role;


--
-- Name: TABLE booking_messages; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.booking_messages TO service_role;


--
-- Name: TABLE booking_offers; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.booking_offers TO service_role;


--
-- Name: TABLE booking_resources; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.booking_resources TO service_role;


--
-- Name: TABLE booking_services; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.booking_services TO service_role;


--
-- Name: TABLE booking_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.booking_settings TO service_role;


--
-- Name: TABLE booking_waitlist; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.booking_waitlist TO service_role;


--
-- Name: TABLE business_trip_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.business_trip_items TO service_role;


--
-- Name: TABLE business_trips; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.business_trips TO service_role;


--
-- Name: TABLE calendar_connections; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.calendar_connections TO service_role;


--
-- Name: TABLE calendar_imported_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.calendar_imported_events TO service_role;


--
-- Name: TABLE calendar_task_done; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.calendar_task_done TO service_role;


--
-- Name: TABLE cash_register_reports; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.cash_register_reports TO service_role;


--
-- Name: TABLE checklist_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.checklist_items TO service_role;


--
-- Name: TABLE cit_adjustments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.cit_adjustments TO service_role;


--
-- Name: TABLE cit_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.cit_settings TO service_role;


--
-- Name: TABLE client_notifications; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.client_notifications TO service_role;


--
-- Name: TABLE comm_company_packages; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.comm_company_packages TO service_role;


--
-- Name: TABLE comm_ledger; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.comm_ledger TO service_role;


--
-- Name: TABLE comm_packages; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.comm_packages TO service_role;


--
-- Name: TABLE comm_plans; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.comm_plans TO service_role;


--
-- Name: TABLE comm_rates; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.comm_rates TO service_role;


--
-- Name: TABLE comm_topup_requests; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.comm_topup_requests TO service_role;


--
-- Name: TABLE comm_wallets; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.comm_wallets TO service_role;


--
-- Name: TABLE companies; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.companies TO service_role;


--
-- Name: TABLE company_access_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_access_events TO service_role;


--
-- Name: TABLE company_activity_log; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_activity_log TO service_role;


--
-- Name: SEQUENCE company_activity_log_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.company_activity_log_id_seq TO service_role;


--
-- Name: TABLE company_admin_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_admin_events TO service_role;


--
-- Name: TABLE company_bank_accounts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_bank_accounts TO service_role;


--
-- Name: TABLE company_cash_entries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_cash_entries TO service_role;


--
-- Name: TABLE company_contracts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_contracts TO service_role;


--
-- Name: TABLE company_custom_roles; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_custom_roles TO service_role;


--
-- Name: TABLE company_doc_folders; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_doc_folders TO service_role;


--
-- Name: TABLE company_file_transfer; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_file_transfer TO service_role;


--
-- Name: TABLE company_financing; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_financing TO service_role;


--
-- Name: TABLE company_financing_files; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_financing_files TO service_role;


--
-- Name: TABLE company_grants; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_grants TO service_role;


--
-- Name: TABLE company_invitations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_invitations TO service_role;


--
-- Name: TABLE company_licenses; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_licenses TO service_role;


--
-- Name: TABLE company_onboarding; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_onboarding TO service_role;


--
-- Name: TABLE company_phones; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_phones TO service_role;


--
-- Name: TABLE company_stamp_uses; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_stamp_uses TO service_role;


--
-- Name: TABLE company_stamps; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_stamps TO service_role;


--
-- Name: TABLE company_users; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.company_users TO service_role;


--
-- Name: TABLE contractor_payment_terms; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.contractor_payment_terms TO service_role;


--
-- Name: TABLE conversations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.conversations TO service_role;


--
-- Name: TABLE costing_kit_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.costing_kit_items TO service_role;


--
-- Name: TABLE costing_kits; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.costing_kits TO service_role;


--
-- Name: TABLE costing_material_purchases; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.costing_material_purchases TO service_role;


--
-- Name: TABLE costing_materials; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.costing_materials TO service_role;


--
-- Name: TABLE costing_purchase_links; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.costing_purchase_links TO service_role;


--
-- Name: TABLE costing_purchase_scans; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.costing_purchase_scans TO service_role;


--
-- Name: TABLE customer_comm_channels; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.customer_comm_channels TO service_role;


--
-- Name: TABLE customer_comm_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.customer_comm_settings TO service_role;


--
-- Name: TABLE customer_contacts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.customer_contacts TO service_role;


--
-- Name: TABLE customer_messages; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.customer_messages TO service_role;


--
-- Name: TABLE customer_msg_templates; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.customer_msg_templates TO service_role;


--
-- Name: TABLE customer_shared_files; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.customer_shared_files TO service_role;


--
-- Name: TABLE demo_leads; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.demo_leads TO service_role;


--
-- Name: TABLE document_handovers; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.document_handovers TO service_role;


--
-- Name: TABLE document_status_history; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.document_status_history TO service_role;


--
-- Name: TABLE documents; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.documents TO service_role;


--
-- Name: TABLE email_inbound_blocked; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.email_inbound_blocked TO service_role;


--
-- Name: TABLE email_inbound_log; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.email_inbound_log TO service_role;


--
-- Name: TABLE email_signatures; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.email_signatures TO service_role;


--
-- Name: TABLE employees; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.employees TO service_role;


--
-- Name: TABLE employment_contracts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.employment_contracts TO service_role;


--
-- Name: TABLE equipment_inspections; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.equipment_inspections TO service_role;


--
-- Name: TABLE expense_refund_payees; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.expense_refund_payees TO service_role;


--
-- Name: TABLE faq_patterns; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.faq_patterns TO service_role;


--
-- Name: TABLE fixed_asset_changes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.fixed_asset_changes TO service_role;


--
-- Name: TABLE fixed_asset_skips; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.fixed_asset_skips TO service_role;


--
-- Name: TABLE fixed_assets; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.fixed_assets TO service_role;


--
-- Name: TABLE gl_accounts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.gl_accounts TO service_role;


--
-- Name: TABLE gl_entries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.gl_entries TO service_role;


--
-- Name: TABLE gl_fiscal_years; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.gl_fiscal_years TO service_role;


--
-- Name: TABLE gl_jpk_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.gl_jpk_settings TO service_role;


--
-- Name: TABLE gl_lines; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.gl_lines TO service_role;


--
-- Name: TABLE hr_alerts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_alerts TO service_role;


--
-- Name: TABLE hr_contract_register; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_contract_register TO service_role;


--
-- Name: TABLE hr_contract_sign_reminders; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_contract_sign_reminders TO service_role;


--
-- Name: TABLE hr_contract_templates; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_contract_templates TO service_role;


--
-- Name: TABLE hr_documents; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_documents TO service_role;


--
-- Name: TABLE hr_payroll_recon_imports; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_payroll_recon_imports TO service_role;


--
-- Name: TABLE hr_payroll_recon_marks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_payroll_recon_marks TO service_role;


--
-- Name: TABLE hr_postings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_postings TO service_role;


--
-- Name: TABLE hr_required_documents; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_required_documents TO service_role;


--
-- Name: TABLE hr_timesheet_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_timesheet_events TO service_role;


--
-- Name: TABLE hr_timesheets; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_timesheets TO service_role;


--
-- Name: TABLE hr_work_groups; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.hr_work_groups TO service_role;


--
-- Name: TABLE insurance_history_requests; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.insurance_history_requests TO service_role;


--
-- Name: TABLE insurance_periods; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.insurance_periods TO service_role;


--
-- Name: TABLE insurance_policies; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.insurance_policies TO service_role;


--
-- Name: TABLE integration_requests; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.integration_requests TO service_role;


--
-- Name: TABLE intent_patterns; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.intent_patterns TO service_role;


--
-- Name: TABLE intent_responses; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.intent_responses TO service_role;


--
-- Name: TABLE intent_usage_logs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.intent_usage_logs TO service_role;


--
-- Name: TABLE intent_usage_monthly; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.intent_usage_monthly TO service_role;


--
-- Name: TABLE intent_usage_yearly; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.intent_usage_yearly TO service_role;


--
-- Name: TABLE investor_flows; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.investor_flows TO service_role;


--
-- Name: TABLE investor_stakes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.investor_stakes TO service_role;


--
-- Name: TABLE invoice_categories; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_categories TO service_role;


--
-- Name: TABLE invoice_contractors; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_contractors TO service_role;


--
-- Name: TABLE invoice_counters; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_counters TO service_role;


--
-- Name: TABLE invoice_deductions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_deductions TO service_role;


--
-- Name: TABLE invoice_emails; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_emails TO service_role;


--
-- Name: TABLE invoice_line_allocations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_line_allocations TO service_role;


--
-- Name: TABLE invoice_numbering_checks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_numbering_checks TO service_role;


--
-- Name: TABLE invoice_numbering_dismissed; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_numbering_dismissed TO service_role;


--
-- Name: TABLE invoice_print_logos; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_print_logos TO service_role;


--
-- Name: TABLE invoice_products; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_products TO service_role;


--
-- Name: TABLE invoice_relations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_relations TO service_role;


--
-- Name: TABLE invoice_scopes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_scopes TO service_role;


--
-- Name: TABLE invoice_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_settings TO service_role;


--
-- Name: TABLE invoice_stores; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.invoice_stores TO service_role;


--
-- Name: TABLE job_valuations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.job_valuations TO service_role;


--
-- Name: TABLE jpk_files; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.jpk_files TO service_role;


--
-- Name: TABLE kpir_entries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.kpir_entries TO service_role;


--
-- Name: TABLE kpir_inventories; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.kpir_inventories TO service_role;


--
-- Name: TABLE kpir_overrides; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.kpir_overrides TO service_role;


--
-- Name: TABLE ksef_auth_sessions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ksef_auth_sessions TO service_role;


--
-- Name: TABLE ksef_credentials; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ksef_credentials TO service_role;


--
-- Name: TABLE ksef_error_logs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ksef_error_logs TO service_role;


--
-- Name: TABLE ksef_imported_invoices; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ksef_imported_invoices TO service_role;


--
-- Name: TABLE ksef_integrations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ksef_integrations TO service_role;


--
-- Name: TABLE ksef_send_passes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ksef_send_passes TO service_role;


--
-- Name: TABLE ksef_sync_runs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ksef_sync_runs TO service_role;


--
-- Name: TABLE ksef_xml_runs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ksef_xml_runs TO service_role;


--
-- Name: TABLE late_document_alerts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.late_document_alerts TO service_role;


--
-- Name: TABLE leases; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.leases TO service_role;


--
-- Name: TABLE legal_params; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.legal_params TO service_role;


--
-- Name: TABLE mail_account_hidden; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.mail_account_hidden TO service_role;


--
-- Name: TABLE mail_account_members; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.mail_account_members TO service_role;


--
-- Name: TABLE mail_accounts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.mail_accounts TO service_role;


--
-- Name: TABLE mail_misk_inbox_access; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.mail_misk_inbox_access TO service_role;


--
-- Name: TABLE mail_user_prefs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.mail_user_prefs TO service_role;


--
-- Name: TABLE message_attachments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.message_attachments TO service_role;


--
-- Name: TABLE message_signatures; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.message_signatures TO service_role;


--
-- Name: TABLE message_templates; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.message_templates TO service_role;


--
-- Name: TABLE message_thread_members; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.message_thread_members TO service_role;


--
-- Name: TABLE message_threads; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.message_threads TO service_role;


--
-- Name: TABLE messages; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.messages TO service_role;


--
-- Name: TABLE mf_submissions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.mf_submissions TO service_role;


--
-- Name: TABLE misk_applied_migrations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.misk_applied_migrations TO service_role;


--
-- Name: TABLE misk_invoice_deliveries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.misk_invoice_deliveries TO service_role;


--
-- Name: TABLE miska_action_log; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_action_log TO service_role;


--
-- Name: TABLE miska_anomaly_dismissed; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_anomaly_dismissed TO service_role;


--
-- Name: TABLE miska_chat_history; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_chat_history TO service_role;


--
-- Name: TABLE miska_conversations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_conversations TO service_role;


--
-- Name: TABLE miska_document_decisions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_document_decisions TO service_role;


--
-- Name: TABLE miska_help_bubble; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_help_bubble TO service_role;


--
-- Name: TABLE miska_knowledge; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_knowledge TO service_role;


--
-- Name: TABLE miska_learned_patterns; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_learned_patterns TO service_role;


--
-- Name: TABLE miska_learning_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_learning_events TO service_role;


--
-- Name: SEQUENCE miska_learning_events_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.miska_learning_events_id_seq TO service_role;


--
-- Name: TABLE miska_reminders; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_reminders TO service_role;


--
-- Name: TABLE miska_suggestions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_suggestions TO service_role;


--
-- Name: TABLE miska_user_prefs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.miska_user_prefs TO service_role;


--
-- Name: TABLE month_closing_changes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.month_closing_changes TO service_role;


--
-- Name: TABLE month_closings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.month_closings TO service_role;


--
-- Name: TABLE monthly_checklists; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.monthly_checklists TO service_role;


--
-- Name: TABLE notification_history; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.notification_history TO service_role;


--
-- Name: TABLE offer_costing_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.offer_costing_settings TO service_role;


--
-- Name: TABLE offer_item_synonyms; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.offer_item_synonyms TO service_role;


--
-- Name: TABLE office_client_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.office_client_settings TO service_role;


--
-- Name: TABLE office_commission_offices; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.office_commission_offices TO service_role;


--
-- Name: TABLE office_commissions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.office_commissions TO service_role;


--
-- Name: TABLE office_saved_views; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.office_saved_views TO service_role;


--
-- Name: TABLE office_staff_rates; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.office_staff_rates TO service_role;


--
-- Name: TABLE office_status_marks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.office_status_marks TO service_role;


--
-- Name: TABLE office_time_auto; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.office_time_auto TO service_role;


--
-- Name: TABLE office_time_entries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.office_time_entries TO service_role;


--
-- Name: TABLE office_time_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.office_time_settings TO service_role;


--
-- Name: TABLE onboarding_need_groups; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.onboarding_need_groups TO service_role;


--
-- Name: SEQUENCE onboarding_need_groups_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.onboarding_need_groups_id_seq TO service_role;


--
-- Name: TABLE payroll_ai_validations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.payroll_ai_validations TO service_role;


--
-- Name: TABLE payroll_audit_log; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.payroll_audit_log TO service_role;


--
-- Name: TABLE payroll_entries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.payroll_entries TO service_role;


--
-- Name: TABLE payroll_lists; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.payroll_lists TO service_role;


--
-- Name: TABLE person_overlap_scans; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.person_overlap_scans TO service_role;


--
-- Name: TABLE person_overlaps; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.person_overlaps TO service_role;


--
-- Name: TABLE personal_access_grants; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.personal_access_grants TO service_role;


--
-- Name: TABLE personal_accounts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.personal_accounts TO service_role;


--
-- Name: TABLE personal_ai_usage; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.personal_ai_usage TO service_role;


--
-- Name: TABLE personal_plans; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.personal_plans TO service_role;


--
-- Name: TABLE personal_tax_documents; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.personal_tax_documents TO service_role;


--
-- Name: TABLE phone_claims; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.phone_claims TO service_role;


--
-- Name: TABLE phone_demo_backup_266; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.phone_demo_backup_266 TO service_role;


--
-- Name: TABLE phone_verifications; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.phone_verifications TO service_role;


--
-- Name: TABLE pit_declarations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pit_declarations TO service_role;


--
-- Name: TABLE pit_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pit_settings TO service_role;


--
-- Name: TABLE pkd_checks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pkd_checks TO service_role;


--
-- Name: TABLE planned_absences; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.planned_absences TO service_role;


--
-- Name: TABLE privacy_consents; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.privacy_consents TO service_role;


--
-- Name: TABLE product_departments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.product_departments TO service_role;


--
-- Name: TABLE project_budget_alerts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.project_budget_alerts TO service_role;


--
-- Name: TABLE project_budget_assignments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.project_budget_assignments TO service_role;


--
-- Name: TABLE project_budget_lines; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.project_budget_lines TO service_role;


--
-- Name: TABLE project_contracts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.project_contracts TO service_role;


--
-- Name: TABLE project_diary_entries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.project_diary_entries TO service_role;


--
-- Name: TABLE project_expenses; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.project_expenses TO service_role;


--
-- Name: TABLE projects; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.projects TO service_role;


--
-- Name: TABLE protocol_project_requests; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.protocol_project_requests TO service_role;


--
-- Name: TABLE protocol_writer_offers; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.protocol_writer_offers TO service_role;


--
-- Name: TABLE protocol_writer_projects; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.protocol_writer_projects TO service_role;


--
-- Name: TABLE protocol_writers; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.protocol_writers TO service_role;


--
-- Name: TABLE public_tender_marks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.public_tender_marks TO service_role;


--
-- Name: TABLE public_tender_sync; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.public_tender_sync TO service_role;


--
-- Name: TABLE public_tenders; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.public_tenders TO service_role;


--
-- Name: TABLE purchase_invoice_payments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.purchase_invoice_payments TO service_role;


--
-- Name: TABLE purchase_notices; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.purchase_notices TO service_role;


--
-- Name: TABLE push_subscriptions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.push_subscriptions TO service_role;


--
-- Name: SEQUENCE push_subscriptions_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.push_subscriptions_id_seq TO service_role;


--
-- Name: TABLE received_delivery_note_lines; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.received_delivery_note_lines TO service_role;


--
-- Name: TABLE received_delivery_notes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.received_delivery_notes TO service_role;


--
-- Name: TABLE record_comments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.record_comments TO service_role;


--
-- Name: TABLE recurring_invoices; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.recurring_invoices TO service_role;


--
-- Name: TABLE referral_codes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.referral_codes TO service_role;


--
-- Name: TABLE referral_commissions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.referral_commissions TO service_role;


--
-- Name: TABLE referral_invoice_lines; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.referral_invoice_lines TO service_role;


--
-- Name: TABLE referrals; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.referrals TO service_role;


--
-- Name: TABLE sales_invoice_attachments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sales_invoice_attachments TO service_role;


--
-- Name: TABLE sales_invoice_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sales_invoice_items TO service_role;


--
-- Name: TABLE sales_invoice_payments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sales_invoice_payments TO service_role;


--
-- Name: TABLE sales_invoices; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sales_invoices TO service_role;


--
-- Name: TABLE sales_offers; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sales_offers TO service_role;


--
-- Name: TABLE shop_connections; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.shop_connections TO service_role;


--
-- Name: TABLE shop_orders; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.shop_orders TO service_role;


--
-- Name: TABLE shop_settlement_ops; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.shop_settlement_ops TO service_role;


--
-- Name: TABLE site_protocols; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.site_protocols TO service_role;


--
-- Name: TABLE site_work_entries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.site_work_entries TO service_role;


--
-- Name: TABLE site_worker_assignments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.site_worker_assignments TO service_role;


--
-- Name: TABLE site_workers; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.site_workers TO service_role;


--
-- Name: TABLE supplier_prepaid_accounts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.supplier_prepaid_accounts TO service_role;


--
-- Name: TABLE system_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.system_settings TO service_role;


--
-- Name: TABLE tax_advisors; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tax_advisors TO service_role;


--
-- Name: TABLE tax_obligation_payments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tax_obligation_payments TO service_role;


--
-- Name: TABLE tax_obligation_templates; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tax_obligation_templates TO service_role;


--
-- Name: TABLE tax_obligations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tax_obligations TO service_role;


--
-- Name: TABLE tax_obligations_summary; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tax_obligations_summary TO service_role;


--
-- Name: TABLE tax_returns; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tax_returns TO service_role;


--
-- Name: TABLE timesheets; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.timesheets TO service_role;


--
-- Name: TABLE tire_appointments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_appointments TO service_role;


--
-- Name: TABLE tire_charges; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_charges TO service_role;


--
-- Name: TABLE tire_customers; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_customers TO service_role;


--
-- Name: TABLE tire_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_events TO service_role;


--
-- Name: TABLE tire_intake_drafts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_intake_drafts TO service_role;


--
-- Name: TABLE tire_locations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_locations TO service_role;


--
-- Name: TABLE tire_messages; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_messages TO service_role;


--
-- Name: TABLE tire_set_photos; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_set_photos TO service_role;


--
-- Name: TABLE tire_sets; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_sets TO service_role;


--
-- Name: TABLE tire_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_settings TO service_role;


--
-- Name: TABLE tire_stays; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_stays TO service_role;


--
-- Name: TABLE tire_vehicles; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tire_vehicles TO service_role;


--
-- Name: TABLE ui_translations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ui_translations TO service_role;


--
-- Name: TABLE usage_pricing; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.usage_pricing TO service_role;


--
-- Name: TABLE user_accountants; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.user_accountants TO service_role;


--
-- Name: TABLE user_action_daily; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.user_action_daily TO service_role;


--
-- Name: SEQUENCE user_action_daily_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.user_action_daily_id_seq TO service_role;


--
-- Name: TABLE user_activity_daily; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.user_activity_daily TO service_role;


--
-- Name: SEQUENCE user_activity_daily_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.user_activity_daily_id_seq TO service_role;


--
-- Name: TABLE user_error_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.user_error_events TO service_role;


--
-- Name: TABLE user_login_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.user_login_events TO service_role;


--
-- Name: TABLE user_notices; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.user_notices TO service_role;


--
-- Name: TABLE users; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.users TO service_role;


--
-- Name: TABLE value_survey_ai_groups; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.value_survey_ai_groups TO service_role;


--
-- Name: SEQUENCE value_survey_ai_groups_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.value_survey_ai_groups_id_seq TO service_role;


--
-- Name: TABLE vehicle_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.vehicle_events TO service_role;


--
-- Name: TABLE vehicle_mileage_months; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.vehicle_mileage_months TO service_role;


--
-- Name: TABLE vehicle_routes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.vehicle_routes TO service_role;


--
-- Name: TABLE vehicle_trips; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.vehicle_trips TO service_role;


--
-- Name: TABLE vehicles; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.vehicles TO service_role;


--
-- Name: TABLE visitor_chat_messages; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.visitor_chat_messages TO service_role;


--
-- Name: TABLE visitor_leads; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.visitor_leads TO service_role;


--
-- Name: TABLE voice_messages; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.voice_messages TO service_role;


--
-- Name: TABLE warehouse_categories; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.warehouse_categories TO service_role;


--
-- Name: TABLE warehouse_item_aliases; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.warehouse_item_aliases TO service_role;


--
-- Name: TABLE warehouse_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.warehouse_items TO service_role;


--
-- Name: TABLE warehouse_moves; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.warehouse_moves TO service_role;


--
-- Name: TABLE warehouse_sale_scans; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.warehouse_sale_scans TO service_role;


--
-- Name: TABLE warehouse_scans; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.warehouse_scans TO service_role;


--
-- Name: TABLE warehouse_stocktake_lines; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.warehouse_stocktake_lines TO service_role;


--
-- Name: TABLE warehouse_stocktakes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.warehouse_stocktakes TO service_role;


--
-- Name: TABLE whatsapp_messages; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.whatsapp_messages TO service_role;


--
-- Name: TABLE whatsapp_pending_invoices; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.whatsapp_pending_invoices TO service_role;


--
-- Name: TABLE work_protocols; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.work_protocols TO service_role;


--
-- Name: TABLE zus_balances; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.zus_balances TO service_role;


--
-- Name: TABLE zus_client_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.zus_client_settings TO service_role;


--
-- Name: TABLE zus_declarations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.zus_declarations TO service_role;


--
-- Name: TABLE zus_months; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.zus_months TO service_role;


--
-- Name: TABLE zus_registrations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.zus_registrations TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- PostgreSQL database dump complete
--



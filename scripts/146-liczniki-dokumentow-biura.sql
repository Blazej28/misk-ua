-- 146: liczniki dokumentów przy kliencie biura (Moi klienci → Czas pracy → zakładka „Liczniki dokumentów”)
--  * office_time_settings.hidden_counters: liczniki, które dana osoba biura ukryła (zapamiętane na koncie)
--  * office_document_counters(company_ids, d_from, d_to): ile dokumentów każdego rodzaju miał klient w okresie
--    (faktury sprzedaży i zakupu, korekty, zapisy w księgach, operacje bankowe, raporty kasy, listy płac, pracownicy,
--     zleceniobiorcy, deklaracje ZUS, zgłoszenia ZUS, JPK_V7, deklaracje PIT, środki trwałe)
-- Funkcję woła tylko serwer (service role). Wycofanie: scripts/146-liczniki-dokumentow-biura-ROLLBACK.sql
ALTER TABLE public.office_time_settings
  ADD COLUMN IF NOT EXISTS hidden_counters text[] NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date)
RETURNS TABLE (company_id text, counter text, n bigint)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH ym AS (
    SELECT to_char(d_from, 'YYYY-MM') AS m, extract(year FROM d_from)::int AS y, extract(month FROM d_from)::int AS mm
  ),
  -- faktury sprzedaży wystawione w programie (bez szkiców i proform)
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
  -- sprzedaż z KSeF, której nie ma już wśród faktur wystawionych w programie (bez podwójnego liczenia)
  ksef_sales AS (
    SELECT k.* FROM ksef k
    WHERE k.subject_type = 'Subject1'
      AND NOT EXISTS (SELECT 1 FROM own_sales o WHERE o.company_id = k.company_id AND o.ksef_number IS NOT NULL AND o.ksef_number = k.ksef_number)
  ),
  -- papierowe faktury kosztowe dodane jako dokument, niepołączone z fakturą z KSeF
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

REVOKE ALL ON FUNCTION public.office_document_counters(text[], date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.office_document_counters(text[], date, date) TO service_role;

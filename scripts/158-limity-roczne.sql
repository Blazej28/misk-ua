-- 158: limity roczne klientów (zwolnienie z VAT 240 tys. zł, ryczałt 2 mln euro, pełne księgi 2,5 mln euro)
--  * office_year_revenue(company_ids, d_from, d_to): sprzedaż netto w PLN narastająco w okresie
--    (faktury wystawione w programie + sprzedaż pobrana z KSeF, której nie ma w programie + raporty kasy fiskalnej)
-- Funkcję woła tylko serwer (service role). Wycofanie: scripts/158-limity-roczne-ROLLBACK.sql
CREATE OR REPLACE FUNCTION public.office_year_revenue(company_ids text[], d_from date, d_to date)
RETURNS TABLE (company_id text, sales_net numeric, cash_net numeric)
LANGUAGE sql
STABLE
SET search_path = public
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

REVOKE ALL ON FUNCTION public.office_year_revenue(text[], date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.office_year_revenue(text[], date, date) TO service_role;

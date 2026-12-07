-- 169-data-sprzedazy-ksef.sql
-- Data sprzedaży (P_6) na fakturach pobranych z KSeF / ze zdjęć.
-- Zestawienia sprzedaży na pulpicie liczą miesiąc wg daty sprzedaży
-- (P_6, a dla faktur za okres P_6_Do); gdy na fakturze jej nie ma, data sprzedaży = data wystawienia (P_1).
-- VAT dalej wg daty wystawienia.

CREATE OR REPLACE FUNCTION public.fa_sale_date(xml text, fallback date)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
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

ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS sale_date date;

CREATE OR REPLACE FUNCTION public.ksef_invoice_set_sale_date()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.sale_date := public.fa_sale_date(NEW.xml_content, NEW.issue_date);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_ksef_invoice_sale_date ON public.ksef_imported_invoices;
CREATE TRIGGER trg_ksef_invoice_sale_date
  BEFORE INSERT OR UPDATE OF xml_content, issue_date ON public.ksef_imported_invoices
  FOR EACH ROW EXECUTE FUNCTION public.ksef_invoice_set_sale_date();

-- Uzupełnienie istniejących faktur
UPDATE public.ksef_imported_invoices
SET sale_date = public.fa_sale_date(xml_content, issue_date)
WHERE sale_date IS DISTINCT FROM public.fa_sale_date(xml_content, issue_date);

CREATE INDEX IF NOT EXISTS ksef_imported_invoices_company_sale_date_idx
  ON public.ksef_imported_invoices (company_id, subject_type, sale_date);

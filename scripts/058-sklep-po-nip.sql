-- 058: Nowa faktura zakupowa (np. z KSeF) bez sklepu dostaje sklep po NIP sprzedawcy:
-- ten sam sklep co ostatnia faktura tej firmy od tego NIP. Gdy takiej nie ma, a firma ma na liście
-- sklep „Inny”, dostaje „Inny”. Firmy bez listy sklepów: bez zmian. Wycofanie: 058-sklep-po-nip-ROLLBACK.sql
CREATE OR REPLACE FUNCTION public.ksef_invoice_default_store() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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

DROP TRIGGER IF EXISTS trg_ksef_invoice_default_store ON public.ksef_imported_invoices;
CREATE TRIGGER trg_ksef_invoice_default_store
  BEFORE INSERT ON public.ksef_imported_invoices
  FOR EACH ROW EXECUTE FUNCTION public.ksef_invoice_default_store();
CREATE INDEX IF NOT EXISTS idx_ksef_imported_company_nip ON public.ksef_imported_invoices(company_id, seller_nip) WHERE store_id IS NOT NULL;

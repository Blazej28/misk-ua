-- 170 (UA): Szablon PDF zapisany przy fakturze (BUG-001: faktura z historii w uproszczonym układzie)
--   Przy wystawieniu aplikacja zapisuje przy fakturze szablon wyglądu (print_template)
--   i logo z tej chwili (print_logo_id → invoice_print_logos, jedna kopia logo na wersję).
--   Faktura otwarta później (lista, link dla klienta, PDF) wygląda jak w dniu wystawienia,
--   nawet gdy firma zmieni logo albo domyślny szablon.
-- Faktury wystawione wcześniej: szablon domyślny z chwili wdrożenia ('premium-1') i bieżące logo firmy.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 170-szablon-pdf-faktury-ROLLBACK.sql
BEGIN;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a
  WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.invoice_print_logos (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      hash text NOT NULL,
      logo_data text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (company_id, hash)
    )$f$, id_type);
END $$;

-- Tylko serwer (klucz serwisowy) czyta i zapisuje wersje logo
ALTER TABLE public.invoice_print_logos ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sales_invoices
  ADD COLUMN IF NOT EXISTS print_template text,
  ADD COLUMN IF NOT EXISTS print_logo_id uuid REFERENCES public.invoice_print_logos(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.sales_invoices.print_template IS 'Szablon wyglądu faktury zapisany przy wystawieniu (lib/invoicing/print-template.ts)';
COMMENT ON COLUMN public.sales_invoices.print_logo_id IS 'Logo z dnia wystawienia (NULL przy zapisanym szablonie = faktura bez logo)';

-- Wcześniej wystawione faktury: bieżące logo firmy jako wersja z chwili wdrożenia
INSERT INTO public.invoice_print_logos (company_id, hash, logo_data)
SELECT s.company_id, md5(s.logo_data), s.logo_data
FROM public.invoice_settings s
WHERE s.logo_data IS NOT NULL AND s.logo_data <> ''
ON CONFLICT (company_id, hash) DO NOTHING;

UPDATE public.sales_invoices i
SET print_template = 'premium-1',
    print_logo_id = (
      SELECT l.id FROM public.invoice_print_logos l
      JOIN public.invoice_settings s ON s.company_id = l.company_id AND md5(s.logo_data) = l.hash
      WHERE l.company_id = i.company_id
      LIMIT 1
    )
WHERE i.print_template IS NULL AND i.status <> 'draft';

COMMIT;

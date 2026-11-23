-- 034: Zakresy (osobny słownik firmy, obok kategorii kosztów i projektów)
--   invoice_scopes: lista zakresów firmy, edytowana w Ustawieniach programu
--   ksef_imported_invoices.scope_id, invoice_line_allocations.scope_id: zakres faktury / pozycji („KILKA”)
-- Przenosi 26 pozycji FACHOWCY dodanych w 032 z kategorii do zakresów (z tym samym id),
-- a ich przypisania na fakturach i pozycjach z category_id do scope_id. Nic nie jest kasowane z faktur.
-- Można uruchomić wielokrotnie. Wycofanie: 034-zakresy-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.invoice_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  color text NOT NULL DEFAULT 'slate',
  sort_order int NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_scopes_name ON public.invoice_scopes(company_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS idx_invoice_scopes_company ON public.invoice_scopes(company_id, sort_order);
ALTER TABLE public.invoice_scopes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_scopes FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on invoice_scopes" ON public.invoice_scopes;
CREATE POLICY "Service role full access on invoice_scopes"
  ON public.invoice_scopes FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS scope_id uuid REFERENCES public.invoice_scopes(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_ksef_imported_scope ON public.ksef_imported_invoices(scope_id) WHERE scope_id IS NOT NULL;
ALTER TABLE public.invoice_line_allocations
  ADD COLUMN IF NOT EXISTS scope_id uuid REFERENCES public.invoice_scopes(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_ila_scope ON public.invoice_line_allocations(scope_id) WHERE scope_id IS NOT NULL;

-- Pozycje FACHOWCY z 032 stają się zakresami (ten sam id). Bez tabel tymczasowych, każdy krok
-- działa osobno w SQL Editor i można go powtórzyć.
INSERT INTO public.invoice_scopes (id, company_id, name, color, sort_order, archived_at, created_at)
SELECT ic.id, ic.company_id, ic.name, ic.color, ic.sort_order - 90, ic.archived_at, ic.created_at
FROM public.invoice_categories ic
WHERE ic.company_id = 'company-1780865862829-lmpe3yveb'
  AND ic.name IN ('BHP', 'Usługi prawne', 'Balkony/tarasy', 'Poprawki', 'Wykończenie mieszkań', 'Wykończenie przemysłowe', 'Płytki', 'RBH', 'Ścianki/GK', 'Serwis aut', 'Sprzątanie', 'Szpachlowanie', 'Woda', 'Firmowe', 'Hydroizolacja balkony', 'Naprawa narzędzi', 'Orth', 'Malowanie', 'Sufity modułowe', 'Badania medyczne', 'Auta', 'Przetargi', 'Wszystkie zakresy', 'Obsługa budowy', 'Termoizolacja - wełny', 'Demontaż')
  AND ic.created_at >= TIMESTAMPTZ '2026-11-23 00:00:00+00'
ON CONFLICT DO NOTHING;

-- Przypisania: kategoria → zakres (faktura zachowuje zakres, kategoria zostaje pusta).
-- Zakres ma ten sam id co dawna kategoria, więc wystarczy dopasowanie po id z invoice_scopes.
UPDATE public.ksef_imported_invoices k SET scope_id = k.category_id, category_id = NULL
WHERE k.category_id IN (SELECT s.id FROM public.invoice_scopes s);
UPDATE public.invoice_line_allocations l SET scope_id = l.category_id, category_id = NULL
WHERE l.category_id IN (SELECT s.id FROM public.invoice_scopes s);

DELETE FROM public.invoice_categories ic
WHERE ic.id IN (SELECT s.id FROM public.invoice_scopes s);

COMMIT;

-- Uczenie MiSKi z decyzji (etap 1: kategorie kosztów faktur zakupowych).
-- Dziennik: co zaproponowała MiSKa (AI albo reguła dostawcy) i co zostawił / wybrał człowiek.
-- Tylko serwer (RLS bez polityk). Usunięcie firmy usuwa jej dziennik.

ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS category_source text;
COMMENT ON COLUMN public.ksef_imported_invoices.category_source IS 'Skąd kategoria nadana automatycznie: ai | rule (reguła dostawcy z decyzji firmy); null = ręcznie';

CREATE TABLE IF NOT EXISTS public.miska_learning_events (
  id bigserial PRIMARY KEY,
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  invoice_id uuid REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'category',
  source text,
  outcome text NOT NULL CHECK (outcome IN ('proposed', 'confirmed', 'corrected', 'manual')),
  proposed_value text,
  final_value text,
  seller_nip text,
  seller_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS miska_learning_events_company_idx ON public.miska_learning_events (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS miska_learning_events_created_idx ON public.miska_learning_events (created_at DESC);
ALTER TABLE public.miska_learning_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.miska_learning_category() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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

DROP TRIGGER IF EXISTS ksef_imported_invoices_miska_learning ON public.ksef_imported_invoices;
CREATE TRIGGER ksef_imported_invoices_miska_learning
  BEFORE INSERT OR UPDATE OF category_id, category_ai, category_source ON public.ksef_imported_invoices
  FOR EACH ROW EXECUTE FUNCTION public.miska_learning_category();

-- Wspólne reguły MiSK (bez danych firm): dostawca (tylko NIP – firmy, nie nazwy osób) → nazwa kategorii,
-- gdy co najmniej 3 różne firmy niezależnie księgują go tak samo (i to większość firm z regułą dla niego).
-- Brak company_id: zostają po usunięciu firmy i pomagają nowym firmom od pierwszego dnia.
CREATE TABLE IF NOT EXISTS public.miska_learned_patterns (
  kind text NOT NULL,
  pattern_key text NOT NULL,
  value text NOT NULL,
  companies integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, pattern_key)
);
ALTER TABLE public.miska_learned_patterns ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.miska_refresh_learned_patterns(p_min_companies integer DEFAULT 3) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
REVOKE ALL ON FUNCTION public.miska_refresh_learned_patterns(integer) FROM PUBLIC, anon, authenticated;

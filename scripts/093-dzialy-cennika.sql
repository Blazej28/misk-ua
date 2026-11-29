-- 093: Działy cennika usług (poziom nad kategorią: Dział → Kategoria → Pozycja).
--   product_departments: lista działów firmy (dodaje/zmienia tylko właściciel lub administrator firmy)
--   invoice_products.department_id: dział pozycji (NULL = „Inne”)
--   invoice_products.department_ai: dział dobrało AI (do sprawdzenia); ręczna zmiana zdejmuje znacznik
-- Startowe działy i przypisania tylko dla FACHOWCÓW. Można uruchomić wielokrotnie.
-- Wycofanie: 093-dzialy-cennika-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.product_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort int NOT NULL DEFAULT 0,
  is_fallback boolean NOT NULL DEFAULT false,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_departments_name ON public.product_departments(company_id, lower(name));
ALTER TABLE public.product_departments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_departments FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on product_departments" ON public.product_departments;
CREATE POLICY "Service role full access on product_departments"
  ON public.product_departments FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.invoice_products
  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.product_departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS department_ai boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_invoice_products_department ON public.invoice_products(department_id);

-- Startowe działy FACHOWCÓW
INSERT INTO public.product_departments (company_id, name, sort, is_fallback)
SELECT 'company-1780865862829-lmpe3yveb', v.name, v.sort, v.fb
FROM (VALUES
  ('Sucha zabudowa', 1, false),
  ('Hydroizolacja (balkony, tarasy)', 2, false),
  ('Płyty warstwowe', 3, false),
  ('Glazura', 4, false),
  ('Prace wykończeniowe', 5, false),
  ('Inne', 99, true)
) AS v(name, sort, fb)
WHERE EXISTS (SELECT 1 FROM public.companies WHERE id = 'company-1780865862829-lmpe3yveb')
ON CONFLICT (company_id, lower(name)) DO NOTHING;

-- Przypisanie z obecnych kategorii (pewne, bez znacznika AI)
UPDATE public.invoice_products p SET department_id = d.id, department_ai = false
FROM public.product_departments d
WHERE p.company_id = 'company-1780865862829-lmpe3yveb' AND d.company_id = p.company_id AND p.department_id IS NULL
  AND d.name = CASE
    WHEN p.category IN ('Ściany działowe Rigips', 'Okładziny ścian Rigips', 'Sufity podwieszane Rigips') THEN 'Sucha zabudowa'
    WHEN p.category = 'Roboty kafelkarskie' THEN 'Glazura'
    WHEN p.category = 'Balkony i tarasy' THEN 'Hydroizolacja (balkony, tarasy)'
    WHEN p.category = 'Klejenie płyt warstwowych' AND p.name NOT ILIKE 'Malowanie%' THEN 'Płyty warstwowe'
  END;

-- Pozycje niejednoznaczne: dział dobrany po treści (jak AI), oznaczony do sprawdzenia
UPDATE public.invoice_products p SET department_id = d.id, department_ai = true
FROM public.product_departments d
WHERE p.company_id = 'company-1780865862829-lmpe3yveb' AND d.company_id = p.company_id AND p.department_id IS NULL
  AND d.name = CASE
    WHEN p.name ILIKE 'Malowanie%' THEN 'Prace wykończeniowe'
    WHEN p.category = 'Pomieszczenia techniczne' AND (p.name ILIKE '%izolac%') THEN 'Hydroizolacja (balkony, tarasy)'
    WHEN p.category = 'Pomieszczenia techniczne' AND (p.name ILIKE '%gres%') THEN 'Glazura'
  END;

COMMIT;

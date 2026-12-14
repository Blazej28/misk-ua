-- 275: Відрядження – квитки, готелі та інші документи, прикріплені до відрядження (prośba klientki 12.12).
--   business_trip_items: вхідний рахунок із Закупівель (purchase_id) або файл із «Моїх документів» (document_id),
--     вид (квиток, готель, проїзд, інше), хто оплатив (працівник → відшкодування у звіті, фірма → лише вартість відрядження),
--     сума у валюті документа і в гривнях. Один документ – лише в одному відрядженні.
--   business_trips.worker_id: особа з табелів (attendance_workers).
-- Нова таблиця і колонка, дані без змін. Можна запускати повторно. Відкат: 275-vidriadzhennia-kvytky-hoteli-ROLLBACK.sql
BEGIN;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.business_trip_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      trip_id uuid NOT NULL REFERENCES public.business_trips(id) ON DELETE CASCADE,
      kind text NOT NULL DEFAULT 'other' CHECK (kind IN ('ticket', 'hotel', 'transport', 'other')),
      source text NOT NULL CHECK (source IN ('purchase', 'document')),
      purchase_id uuid NULL REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
      document_id uuid NULL REFERENCES public.documents(id) ON DELETE CASCADE,
      label text NULL CHECK (label IS NULL OR char_length(label) <= 300),
      amount numeric(14,2) NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'UAH',
      amount_base numeric(14,2) NOT NULL DEFAULT 0,
      paid_by text NOT NULL DEFAULT 'employee' CHECK (paid_by IN ('employee', 'company')),
      nights integer NULL CHECK (nights IS NULL OR nights BETWEEN 0 AND 366),
      created_by text NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CHECK ((source = 'purchase' AND purchase_id IS NOT NULL) OR (source = 'document' AND document_id IS NOT NULL))
    )$f$, id_type);
END $$;

CREATE INDEX IF NOT EXISTS business_trip_items_trip_idx ON public.business_trip_items (trip_id);
CREATE INDEX IF NOT EXISTS business_trip_items_company_idx ON public.business_trip_items (company_id);
CREATE UNIQUE INDEX IF NOT EXISTS business_trip_items_purchase_uq ON public.business_trip_items (purchase_id) WHERE purchase_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS business_trip_items_document_uq ON public.business_trip_items (document_id) WHERE document_id IS NOT NULL;
ALTER TABLE public.business_trip_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_trip_items FROM anon, authenticated;

ALTER TABLE public.business_trips
  ADD COLUMN IF NOT EXISTS worker_id uuid NULL REFERENCES public.attendance_workers(id) ON DELETE SET NULL;

COMMIT;

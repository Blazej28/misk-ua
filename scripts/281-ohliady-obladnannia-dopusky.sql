-- 281 (UA, jak PL 319): Badania i dozór sprzętu (Firma → „Badania sprzętu”, karta pojazdu, karta narzędzia) i uprawnienia operatorów
--  * equipment_inspections: badanie techniczne, UDT okresowe / doraźne, legalizacja tachografu, pomiary elektryczne,
--    przegląd serwisowy – przypięte do auta (vehicles), narzędzia (tools), przedmiotu leasingu (leases) albo sprzętu
--    wpisanego nazwą; termin następnego badania i przypomnienia MiSKI 30/14/7 dni (reminder_ids – do odwołania)
--  * attendance_worker_documents.kind: nowe rodzaje uprawnień w kartotece pracownika – zaświadczenie UDT operatora,
--    SEP, prawo jazdy, upoważnienie pracodawcy do obsługi urządzenia
-- Nowa tabela i nowe wartości, dane bez zmian. Można uruchomić wielokrotnie.
-- Wycofanie: 281-ohliady-obladnannia-dopusky-ROLLBACK.sql
BEGIN;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.equipment_inspections (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      subject_kind text NOT NULL DEFAULT 'other' CHECK (subject_kind IN ('vehicle', 'tool', 'lease', 'other')),
      subject_id uuid NULL,
      subject_name text NOT NULL CHECK (char_length(subject_name) BETWEEN 1 AND 200),
      kind text NOT NULL DEFAULT 'other'
        CHECK (kind IN ('technical', 'udt_periodic', 'udt_adhoc', 'tachograph', 'electrical', 'service', 'other')),
      device_category text NULL
        CHECK (device_category IS NULL OR device_category IN ('forklift', 'platform', 'crane', 'hoist', 'pressure', 'other')),
      registry_number text NULL CHECK (registry_number IS NULL OR char_length(registry_number) <= 60),
      inspector text NULL CHECK (inspector IS NULL OR char_length(inspector) <= 200),
      last_date date NULL,
      due_date date NULL,
      notes text NULL CHECK (notes IS NULL OR char_length(notes) <= 1000),
      document_id uuid NULL REFERENCES public.documents(id) ON DELETE SET NULL,
      reminder_ids uuid[] NOT NULL DEFAULT '{}',
      created_by text NULL REFERENCES public.users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (subject_kind = 'other' OR subject_id IS NOT NULL)
    )$f$, id_type);
END $$;

CREATE INDEX IF NOT EXISTS equipment_inspections_company_idx ON public.equipment_inspections (company_id, due_date);
CREATE INDEX IF NOT EXISTS equipment_inspections_subject_idx ON public.equipment_inspections (subject_kind, subject_id);
-- dostęp tylko z serwera (service role); bez polityk = zwykli użytkownicy nic nie widzą
ALTER TABLE public.equipment_inspections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.equipment_inspections FROM anon, authenticated;

ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check
  CHECK (kind IN ('contract','annex','pit2','statement','id','medical','garnishment','sick_leave','termination',
                  'work_certificate','training','leave_request','other',
                  'height_work','psychotech','sanitary','license','certificate','diploma',
                  'residence_card','work_permit','passport','required_other',
                  'udt_operator','sep','driving_license','operator_authorization'));

COMMIT;

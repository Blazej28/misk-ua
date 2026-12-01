-- 110: komentarze przy fakturach i dokumentach („Z klientem” / „Wewnętrzne”)
-- oraz wieloetapowe ścieżki akceptacji (koszty i faktury sprzedaży przed wysyłką do KSeF).
-- target_type: 'ksef' = ksef_imported_invoices (zakupy i sprzedaż z KSeF/zdjęć), 'sale' = sales_invoices, 'document' = documents.
CREATE TABLE IF NOT EXISTS public.record_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL,
  target_type text NOT NULL CHECK (target_type IN ('ksef', 'sale', 'document')),
  target_id uuid NOT NULL,
  visibility text NOT NULL DEFAULT 'client' CHECK (visibility IN ('client', 'internal')),
  body text NOT NULL,
  author_id text,
  author_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS record_comments_target_idx ON public.record_comments (company_id, target_type, target_id) WHERE deleted_at IS NULL;
ALTER TABLE public.record_comments ENABLE ROW LEVEL SECURITY;

-- Ścieżka akceptacji: kind 'purchase' (koszty) albo 'sale' (sprzedaż przed KSeF).
-- steps = [{ "name": "Kierownik", "approver_ids": ["user-id", …] }, …] – kolejne etapy, w etapie wystarczy jedna osoba.
CREATE TABLE IF NOT EXISTS public.approval_paths (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('purchase', 'sale')),
  name text NOT NULL,
  min_amount numeric,
  max_amount numeric,
  category_id uuid,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS approval_paths_company_idx ON public.approval_paths (company_id, kind);
ALTER TABLE public.approval_paths ENABLE ROW LEVEL SECURITY;

-- Historia akceptacji faktury (kto, kiedy, który etap, uwaga)
CREATE TABLE IF NOT EXISTS public.approval_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL,
  target_type text NOT NULL CHECK (target_type IN ('ksef', 'sale')),
  target_id uuid NOT NULL,
  path_id uuid,
  step int,
  action text NOT NULL CHECK (action IN ('started', 'approved', 'rejected', 'cancelled')),
  user_id text,
  user_name text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS approval_events_target_idx ON public.approval_events (target_type, target_id);
ALTER TABLE public.approval_events ENABLE ROW LEVEL SECURITY;

-- Stan akceptacji na fakturze: approval_status 'pending' | 'approved' | 'rejected' (null = bez ścieżki), approval_step = indeks etapu od 0
ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS approval_path_id uuid,
  ADD COLUMN IF NOT EXISTS approval_step int,
  ADD COLUMN IF NOT EXISTS approval_status text;
ALTER TABLE public.sales_invoices
  ADD COLUMN IF NOT EXISTS approval_path_id uuid,
  ADD COLUMN IF NOT EXISTS approval_step int,
  ADD COLUMN IF NOT EXISTS approval_status text;

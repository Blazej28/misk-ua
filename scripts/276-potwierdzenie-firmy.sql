-- 276: Potwierdzenie, że firma (NIP) należy do osoby, która ją założyła (pomysł: „każdy może na NIP założyć cudzą firmę”).
-- Nowa firma z NIP-em jest niepotwierdzona, do potwierdzenia superadmina (/nimda/potwierdzenie-firm).
-- Wszystkie firmy istniejące przed tą migracją oznaczamy jako potwierdzone ('legacy') – nic się dla nich nie zmienia.
-- Można uruchomić wielokrotnie. Wycofanie: 276-potwierdzenie-firmy-ROLLBACK.sql
BEGIN;

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS owner_verified_at timestamptz;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS owner_verified_method text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS owner_verified_note text;

UPDATE public.companies
SET owner_verified_at = COALESCE(created_at, now()), owner_verified_method = 'legacy'
WHERE owner_verified_at IS NULL AND created_at < '2026-12-15T00:00:00Z';

CREATE INDEX IF NOT EXISTS companies_owner_unverified_idx
  ON public.companies (created_at) WHERE owner_verified_at IS NULL;

COMMIT;

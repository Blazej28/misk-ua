-- Wycofanie 252: usuwa wykryte pary osób (także oznaczenia „to w porządku”) oraz pola NIP i konta w Kadrach.
BEGIN;
DROP TABLE IF EXISTS public.person_overlap_scans;
DROP TABLE IF EXISTS public.person_overlaps;
ALTER TABLE public.attendance_workers DROP COLUMN IF EXISTS nip;
ALTER TABLE public.attendance_workers DROP COLUMN IF EXISTS bank_account;
ALTER TABLE public.employees DROP COLUMN IF EXISTS nip;
ALTER TABLE public.employees DROP COLUMN IF EXISTS bank_account;
COMMIT;

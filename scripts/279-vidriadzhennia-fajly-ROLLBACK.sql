-- ROLLBACK 279: usuwa listę plików i propozycje odczytu z delegowań. Same pliki w magazynie zostają.
ALTER TABLE public.hr_postings DROP COLUMN IF EXISTS files;
ALTER TABLE public.hr_postings DROP COLUMN IF EXISTS ai_proposal;
ALTER TABLE public.hr_postings DROP COLUMN IF EXISTS source;

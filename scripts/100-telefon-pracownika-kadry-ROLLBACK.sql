-- Wycofanie 100: usuwa numer telefonu z kartoteki Kadr (wpisane numery przepadają; numery w „Pracownicy na budowach” zostają).
ALTER TABLE public.attendance_workers DROP COLUMN IF EXISTS phone;

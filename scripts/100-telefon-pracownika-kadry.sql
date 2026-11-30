-- 100: numer telefonu w kartotece Kadr (lista obecności), żeby wybór pracownika w „Pracownicy na budowach”
-- sam uzupełniał numer WhatsApp. Uruchomione przez Claude 2026-11-30. Wycofanie: 100-telefon-pracownika-kadry-ROLLBACK.sql
ALTER TABLE public.attendance_workers ADD COLUMN IF NOT EXISTS phone text;

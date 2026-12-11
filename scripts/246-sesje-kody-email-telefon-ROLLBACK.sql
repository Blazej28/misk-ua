-- ROLLBACK 246 (UA): usuwa tabele kodów i kolumnę sessions_valid_after.
-- Uwaga: po wycofaniu „Wyloguj inne urządzenia”, kody e-mail i potwierdzanie numeru WhatsApp przestają działać
-- (kod omija brakujące tabele: rejestracja bez kodu, numer bez potwierdzenia nie zapisze się – najpierw cofnij kod).
DROP TABLE IF EXISTS public.phone_verifications;
DROP TABLE IF EXISTS public.auth_email_codes;
ALTER TABLE public.users DROP COLUMN IF EXISTS sessions_valid_after;

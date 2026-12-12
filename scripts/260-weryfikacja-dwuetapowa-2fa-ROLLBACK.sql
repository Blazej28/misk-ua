-- ROLLBACK: weryfikacja dwuetapowa (2FA). Uwaga: usuwa ustawienia 2FA wszystkich kont.
ALTER TABLE public.users DROP COLUMN IF EXISTS totp_recovery_hashes;
ALTER TABLE public.users DROP COLUMN IF EXISTS totp_last_step;
ALTER TABLE public.users DROP COLUMN IF EXISTS totp_enabled_at;
ALTER TABLE public.users DROP COLUMN IF EXISTS totp_pending_enc;
ALTER TABLE public.users DROP COLUMN IF EXISTS totp_secret_enc;

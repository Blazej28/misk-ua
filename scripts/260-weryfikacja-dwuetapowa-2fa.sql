-- Weryfikacja dwuetapowa (2FA, kod z aplikacji TOTP) – dobrowolna dla każdego konta (12.12.2026).
-- Sekret tylko zaszyfrowany (AES-256-GCM po stronie serwera), kody zapasowe tylko jako skróty SHA-256.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS totp_secret_enc text;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS totp_pending_enc text;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS totp_enabled_at timestamptz;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS totp_last_step bigint;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS totp_recovery_hashes text[];
COMMENT ON COLUMN public.users.totp_secret_enc IS 'Sekret 2FA (TOTP), zaszyfrowany – lib/auth/totp.ts';
COMMENT ON COLUMN public.users.totp_enabled_at IS 'Kiedy osoba włączyła weryfikację dwuetapową (null = wyłączona)';

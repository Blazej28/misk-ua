-- ============================================================
-- 010: logo firmy (na fakturze i w aplikacji)
-- Dodaje kolumnę invoice_settings.logo_data (obrazek jako data URL, PNG/JPEG/WebP).
-- Idempotentne, tylko dodaje kolumnę.
-- ============================================================
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS logo_data text;
ALTER TABLE public.invoice_settings DROP CONSTRAINT IF EXISTS invoice_settings_logo_data_check;
ALTER TABLE public.invoice_settings ADD CONSTRAINT invoice_settings_logo_data_check
  CHECK (logo_data IS NULL OR (length(logo_data) <= 700000 AND logo_data ~ '^data:image/(png|jpeg|webp);base64,'));

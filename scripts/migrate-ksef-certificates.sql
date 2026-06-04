-- Migration: Enhance KSeF Integrations with Certificate Fields
-- Date: 2026-06-04
-- Description: Add certificate-specific fields to ksef_integrations table

-- Add new certificate fields if they don't exist
ALTER TABLE public.ksef_integrations 
ADD COLUMN IF NOT EXISTS certificate_name text,
ADD COLUMN IF NOT EXISTS certificate_status text DEFAULT 'not_provided' CHECK (certificate_status IN ('not_provided', 'active', 'expired', 'error')),
ADD COLUMN IF NOT EXISTS certificate_valid_from timestamptz,
ADD COLUMN IF NOT EXISTS certificate_valid_to timestamptz,
ADD COLUMN IF NOT EXISTS encrypted_private_key_reference text,
ADD COLUMN IF NOT EXISTS last_connection_test_at timestamptz,
ADD COLUMN IF NOT EXISTS last_connection_test_status text;

-- Update auth_method to ensure certificate is an option
ALTER TABLE public.ksef_integrations 
DROP CONSTRAINT IF EXISTS auth_method_check;

ALTER TABLE public.ksef_integrations 
ADD CONSTRAINT auth_method_check CHECK (auth_method IN ('token', 'certificate', 'accountant_authorization'));

-- Create index on certificate_status for quick lookups
CREATE INDEX IF NOT EXISTS idx_ksef_integrations_certificate_status 
ON public.ksef_integrations(certificate_status);

-- Migration: Create system_settings table for global app configuration
-- Run this in Supabase SQL Editor

-- Create the system_settings table if it doesn't exist
CREATE TABLE IF NOT EXISTS system_settings (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  key text UNIQUE NOT NULL,
  value text,
  description text,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Create index for fast key lookups
CREATE INDEX IF NOT EXISTS idx_system_settings_key ON system_settings(key);

-- Enable RLS
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;

-- Policy for reading settings (all authenticated users can read)
CREATE POLICY IF NOT EXISTS "Allow read for authenticated users"
  ON system_settings
  FOR SELECT
  TO authenticated
  USING (true);

-- Policy for service role (full access)
CREATE POLICY IF NOT EXISTS "Allow full access for service role"
  ON system_settings
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Insert default settings
INSERT INTO system_settings (key, value, description) VALUES
  ('auto_assign_default_accountant', 'false', 'Whether to automatically assign default accountant to new companies'),
  ('auto_assign_default_accountant_enabled_at', NULL, 'When auto-assign was enabled'),
  ('default_accountant_user_id', '', 'User ID of the default accountant to assign')
ON CONFLICT (key) DO NOTHING;

-- Trigger for updated_at
CREATE OR REPLACE FUNCTION update_system_settings_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_system_settings_updated_at ON system_settings;
CREATE TRIGGER trigger_system_settings_updated_at
  BEFORE UPDATE ON system_settings
  FOR EACH ROW
  EXECUTE FUNCTION update_system_settings_updated_at();

-- Verify the table was created
SELECT * FROM system_settings;

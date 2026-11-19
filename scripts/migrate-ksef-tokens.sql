-- Add KSeF token columns to ksef_integrations table
ALTER TABLE ksef_integrations
  ADD COLUMN IF NOT EXISTS access_token      TEXT,
  ADD COLUMN IF NOT EXISTS refresh_token     TEXT,
  ADD COLUMN IF NOT EXISTS token_valid_until TIMESTAMPTZ;

-- Create indexes for faster lookups
CREATE INDEX IF NOT EXISTS idx_ksef_integrations_access_token 
  ON ksef_integrations(access_token);

CREATE INDEX IF NOT EXISTS idx_ksef_integrations_token_valid_until 
  ON ksef_integrations(token_valid_until);

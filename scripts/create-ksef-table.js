#!/usr/bin/env node
/**
 * Script to create KSeF integrations table in Supabase
 * This uses the Supabase SQL API directly
 */

const fs = require('fs');
const path = require('path');

// Load env from .env.local
const envPath = path.join(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf-8');
  envContent.split('\n').forEach(line => {
    if (line.startsWith('POSTGRES_URL=')) {
      process.env.POSTGRES_URL = line.replace('POSTGRES_URL=', '').replace(/^'|'$/g, '');
    }
  });
}

const pgUrl = process.env.POSTGRES_URL;
if (!pgUrl) {
  console.error('❌ Missing POSTGRES_URL');
  process.exit(1);
}

console.log('📝 Creating KSeF integrations table...');

const script = `
CREATE TABLE IF NOT EXISTS public.ksef_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  nip text NOT NULL,
  enabled boolean DEFAULT false,
  environment text DEFAULT 'test' CHECK (environment IN ('test', 'production')),
  auth_method text DEFAULT 'token' CHECK (auth_method IN ('token', 'certificate', 'accountant_authorization')),
  encrypted_token text,
  encrypted_certificate_reference text,
  can_receive_invoices boolean DEFAULT true,
  can_send_invoices boolean DEFAULT false,
  connection_status text DEFAULT 'not_connected' CHECK (connection_status IN ('not_connected', 'connected', 'auth_error', 'no_permission', 'test_mode')),
  last_verified_at timestamptz,
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(company_id)
);

CREATE INDEX IF NOT EXISTS idx_ksef_integrations_company_id ON public.ksef_integrations(company_id);
CREATE INDEX IF NOT EXISTS idx_ksef_integrations_nip ON public.ksef_integrations(nip);

ALTER TABLE public.ksef_integrations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on ksef_integrations"
ON public.ksef_integrations FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "Users can view their company ksef integration"
ON public.ksef_integrations FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT cu.company_id FROM public.company_users cu
    WHERE cu.user_id = auth.uid()
  )
);

CREATE POLICY "Accountants can manage ksef integrations"
ON public.ksef_integrations FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = auth.uid()
    AND u.role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT cu.company_id FROM public.company_users cu
    WHERE cu.user_id = auth.uid()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = auth.uid()
    AND u.role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT cu.company_id FROM public.company_users cu
    WHERE cu.user_id = auth.uid()
  )
);

CREATE OR REPLACE FUNCTION update_ksef_integrations_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_ksef_integrations_updated_at ON public.ksef_integrations;
CREATE TRIGGER trigger_ksef_integrations_updated_at
  BEFORE UPDATE ON public.ksef_integrations
  FOR EACH ROW
  EXECUTE FUNCTION update_ksef_integrations_updated_at();
`;

// Use Node's built-in fetch to execute via Supabase API
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceKey) {
  console.error('❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  console.log('Trying direct PostgreSQL connection...');
  
  // Try direct PostgreSQL if URL and key not available
  tryDirectConnection(pgUrl, script);
} else {
  trySupabaseAPI(supabaseUrl, serviceKey, script);
}

function trySupabaseAPI(supabaseUrl, serviceKey, sql) {
  fetch(`${supabaseUrl}/rest/v1/rpc/exec_sql`, {
    method: 'POST',
    headers: {
      'apikey': serviceKey,
      'Authorization': `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ sql }),
  })
  .then(res => res.json())
  .then(data => {
    if (data.error) {
      console.error('❌ API Error:', data.error);
      console.log('\n⚠️  Table might already exist, which is OK.');
    } else {
      console.log('✅ KSeF integrations table created successfully!');
    }
  })
  .catch(err => {
    console.error('❌ Error:', err.message);
    console.log('\n⚠️  If you see "rpc" not found error, the table might already exist.');
    console.log('Try running the SQL manually in Supabase SQL Editor');
  });
}

function tryDirectConnection(pgUrl, sql) {
  // For direct PostgreSQL - requires pg package
  try {
    const { Client } = require('pg');
    const client = new Client({ connectionString: pgUrl });
    
    client.connect()
      .then(() => client.query(sql))
      .then(() => {
        console.log('✅ KSeF integrations table created successfully!');
        client.end();
      })
      .catch(err => {
        console.error('❌ Error:', err.message);
        client.end();
      });
  } catch (e) {
    console.error('❌ pg package not available');
    console.log('\nTo create the table, run this SQL in Supabase SQL Editor:');
    console.log('---');
    console.log(script);
    console.log('---');
  }
}

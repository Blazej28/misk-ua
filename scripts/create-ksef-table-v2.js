#!/usr/bin/env node
/**
 * Script to create KSeF integrations table in Supabase using SQL API
 */

const fetch = require('node-fetch').default || require('node-fetch');

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceKey) {
  console.error('❌ Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

console.log('📝 Creating KSeF integrations table via SQL...');

const sql = `
CREATE TABLE IF NOT EXISTS public.ksef_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  nip text NOT NULL,
  enabled boolean DEFAULT false,
  environment text DEFAULT 'production' CHECK (environment IN ('test', 'production')),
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
CREATE INDEX IF NOT EXISTS idx_ksef_integrations_status ON public.ksef_integrations(connection_status);

ALTER TABLE public.ksef_integrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on ksef_integrations" ON public.ksef_integrations;
CREATE POLICY "Service role full access on ksef_integrations"
ON public.ksef_integrations FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

DROP POLICY IF EXISTS "Users can view their company ksef integration" ON public.ksef_integrations;
CREATE POLICY "Users can view their company ksef integration"
ON public.ksef_integrations FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT cu.company_id FROM public.company_users cu
    WHERE cu.user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "Accountants can manage ksef integrations" ON public.ksef_integrations;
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

DROP FUNCTION IF EXISTS update_ksef_integrations_updated_at() CASCADE;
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

// Split into individual statements and execute
const statements = sql.split(';').filter(stmt => stmt.trim().length > 0);

console.log(`Executing ${statements.length} SQL statements...`);

let completed = 0;
let errors = [];

async function executeStatements() {
  for (const statement of statements) {
    try {
      const response = await fetch(`${supabaseUrl}/rest/v1/`, {
        method: 'POST',
        headers: {
          'apikey': serviceKey,
          'Authorization': `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal',
        },
        body: JSON.stringify({
          query: statement.trim() + ';'
        }),
      });

      if (!response.ok) {
        const error = await response.text();
        console.warn(`⚠️  Statement might have failed: ${statement.substring(0, 50)}...`);
      }
      completed++;
    } catch (error) {
      errors.push(error.message);
    }
  }

  // Also try using Supabase SDK
  console.log('\n📡 Alternative: Using direct database connection...');
  
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/`, {
      method: 'POST',
      headers: {
        'apikey': serviceKey,
        'Authorization': `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sql: sql
      }),
    });

    if (response.ok) {
      console.log('✅ KSeF integrations table created successfully!');
      process.exit(0);
    } else {
      throw new Error(await response.text());
    }
  } catch (error) {
    console.error('⚠️  Could not create via REST API');
    console.log('\n📋 To create the table manually:');
    console.log('1. Go to https://app.supabase.com/');
    console.log('2. Navigate to SQL Editor');
    console.log('3. Create a new query');
    console.log('4. Paste this SQL:\n');
    console.log(sql);
    console.log('\n5. Run the query');
    process.exit(1);
  }
}

executeStatements().catch(err => {
  console.error('❌ Error:', err);
  process.exit(1);
});

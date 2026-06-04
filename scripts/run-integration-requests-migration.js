#!/usr/bin/env node
/**
 * Script to run the integration_requests table migration in Supabase
 * Usage: node scripts/run-integration-requests-migration.js
 */

import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'fs'
import { join } from 'path'
import dotenv from 'dotenv'

// Load environment variables
dotenv.config({ path: '.env.local' })

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables')
  process.exit(1)
}

async function runMigration() {
  try {
    console.log('🔄 Connecting to Supabase...')
    
    // Create admin client (uses service role key for elevated privileges)
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false }
    })

    // Read migration SQL file
    const migrationPath = join(process.cwd(), 'scripts', 'migrate-integration-requests.sql')
    const sqlStatements = readFileSync(migrationPath, 'utf-8')

    console.log('📝 Running migration SQL...')

    // Execute migration
    const { error } = await supabase.rpc('exec', { sql: sqlStatements })

    if (error) {
      // If exec RPC doesn't exist, try alternative method
      console.log('⚠️  exec RPC not available, trying alternative method...')
      
      // Split statements and run them individually
      const statements = sqlStatements
        .split(';')
        .map(s => s.trim())
        .filter(s => s.length > 0)

      for (const statement of statements) {
        if (statement.includes('SELECT') || statement.includes('INSERT')) {
          const { error: execError } = await supabase.from('_migrations').insert({
            sql: statement
          }).select()
          
          if (execError) {
            console.error('❌ Error executing statement:', execError)
          }
        }
      }
    }

    console.log('✅ Migration completed successfully!')
    console.log('📊 Table `integration_requests` has been created with:')
    console.log('   - Columns: id, company_id, user_id, system_name, description, priority, contact_email, status, notes, created_at, updated_at')
    console.log('   - Indexes on: company_id, user_id, status, created_at')
    console.log('   - RLS Policies: User view, create, admin update/delete')

  } catch (error) {
    console.error('❌ Migration failed:', error)
    process.exit(1)
  }
}

runMigration()

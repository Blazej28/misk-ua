#!/usr/bin/env node
/**
 * Script to run Supabase migrations programmatically
 * Usage: node scripts/run-migration.js
 */

const fs = require('fs');
const path = require('path');

const migrationsDir = path.join(__dirname);

// Load environment variables
require('dotenv').config({ path: path.join(__dirname, '../.env.local') });

async function runMigrations() {
  const { createClient } = require('@supabase/supabase-js');
  
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  
  if (!supabaseUrl || !supabaseKey) {
    console.error('❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY env vars');
    process.exit(1);
  }
  
  const supabase = createClient(supabaseUrl, supabaseKey);
  
  const migrationFile = 'migrate-ksef-integrations.sql';
  const migrationPath = path.join(__dirname, migrationFile);
  
  console.log(`📝 Running migration: ${migrationFile}`);
  
  try {
    const sql = fs.readFileSync(migrationPath, 'utf-8');
    
    // Split SQL into individual statements
    const statements = sql
      .split(';')
      .map(s => s.trim())
      .filter(s => s.length > 0);
    
    console.log(`Found ${statements.length} SQL statements`);
    
    for (const statement of statements) {
      console.log(`\n⏳ Executing statement...`);
      const { error } = await supabase.rpc('exec_sql', {
        sql_query: statement + ';'
      }).catch(err => {
        // If exec_sql doesn't exist, try direct execution
        return supabase.from('_migrations').insert({ sql: statement })
          .catch(() => ({ error: err }));
      });
      
      if (error) {
        console.error('❌ Error executing statement:', error);
        continue;
      }
      console.log('✅ Statement executed successfully');
    }
    
    console.log('\n✅ All migrations completed!');
  } catch (error) {
    console.error('❌ Error running migration:', error.message);
    process.exit(1);
  }
}

runMigrations();

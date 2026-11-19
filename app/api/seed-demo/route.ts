import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import bcrypt from 'bcryptjs'

// Demo data
const DEMO_USERS = [
  { id: 'super-admin-1', email: 'bd4@oop.pl', name: 'Błażej Dąbrowski', role: 'super_admin', phone: '+48731282923' },
  { id: 'accountant-anna-1', email: 'anna.werpachowska@gmail.com', name: 'Anna Werpachowska', role: 'accountant', phone: '+48600100200' },
  { id: 'user-1', email: 'anna.kowalska@biurorachunkowe.pl', name: 'Anna Kowalska', role: 'accountant', phone: '+48600100201' },
  { id: 'user-2', email: 'pawel.nowicki@fachowcy.pl', name: 'Paweł Nowicki', role: 'client', phone: '+48601200300' },
  { id: 'user-3', email: 'marta.wisniewska@goldfish.pl', name: 'Marta Wiśniewska', role: 'client', phone: '+48602300400' },
  { id: 'user-4', email: 'jan.zloty@task.pl', name: 'Jan Złoty', role: 'client', phone: '+48603400500' },
  { id: 'user-5', email: 'katarzyna.srebrna@marcopolo.pl', name: 'Katarzyna Srebrna', role: 'client', phone: '+48604500600' },
  { id: 'user-6', email: 'piotr.brazowy@rama.pl', name: 'Piotr Brązowy', role: 'client', phone: '+48605600700' },
  { id: 'user-7', email: 'blazej.dabrowski@firma.pl', name: 'Błażej Dąbrowski', role: 'client', phone: '+48731282923' },
]

const DEMO_COMPANIES = [
  { id: 'company-1', name: 'Fachowcy Sp. z o.o.', nip: '1234567890', status: 'active', city: 'Warszawa' },
  { id: 'company-2', name: 'The Goldfish S.A.', nip: '2345678901', status: 'active', city: 'Kraków' },
  { id: 'company-3', name: 'TASK Sp. z o.o.', nip: '3456789012', status: 'active', city: 'Gdańsk' },
  { id: 'company-4', name: 'Marco Polo Import-Export', nip: '4567890123', status: 'active', city: 'Poznań' },
  { id: 'company-5', name: 'Andromeda Technologies', nip: '5678901234', status: 'active', city: 'Wrocław' },
  { id: 'company-6', name: 'Tech Giants Sp. z o.o.', nip: '6789012345', status: 'active', city: 'Łódź' },
]

const DEMO_COMPANY_USERS = [
  // Anna Kowalska - księgowa dla wszystkich firm
  { user_id: 'user-1', company_id: 'company-1', role: 'accountant' },
  { user_id: 'user-1', company_id: 'company-2', role: 'accountant' },
  { user_id: 'user-1', company_id: 'company-3', role: 'accountant' },
  { user_id: 'user-1', company_id: 'company-4', role: 'accountant' },
  { user_id: 'user-1', company_id: 'company-5', role: 'accountant' },
  { user_id: 'user-1', company_id: 'company-6', role: 'accountant' },
  
  // Anna Werpachowska - księgowa dla firm 1-4, właściciel firm 5-6
  { user_id: 'accountant-anna-1', company_id: 'company-1', role: 'accountant' },
  { user_id: 'accountant-anna-1', company_id: 'company-2', role: 'accountant' },
  { user_id: 'accountant-anna-1', company_id: 'company-3', role: 'accountant' },
  { user_id: 'accountant-anna-1', company_id: 'company-4', role: 'accountant' },
  { user_id: 'accountant-anna-1', company_id: 'company-5', role: 'company_owner' },
  { user_id: 'accountant-anna-1', company_id: 'company-6', role: 'company_owner' },
  
  // Właściciele firm
  { user_id: 'user-2', company_id: 'company-1', role: 'company_owner' },
  { user_id: 'user-4', company_id: 'company-2', role: 'company_owner' },
  { user_id: 'user-5', company_id: 'company-3', role: 'company_owner' },
  { user_id: 'user-6', company_id: 'company-4', role: 'company_owner' },
  
  // Admini i inne role
  { user_id: 'user-3', company_id: 'company-1', role: 'invoicer' },
  { user_id: 'user-4', company_id: 'company-3', role: 'company_admin' },
  { user_id: 'user-5', company_id: 'company-4', role: 'viewer' },
  { user_id: 'user-7', company_id: 'company-1', role: 'company_admin' },
  { user_id: 'user-7', company_id: 'company-2', role: 'company_admin' },
  { user_id: 'user-7', company_id: 'company-3', role: 'company_admin' },
]

export async function POST(request: Request) {
  // Only allow in development
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Not available in production' }, { status: 403 })
  }

  const secret = request.headers.get('x-seed-secret')
  if (secret !== process.env.SEED_SECRET_KEY) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const supabase = createServiceRoleClient()
    // All demo users have the same password: 12345678
    const demoPasswordHash = await bcrypt.hash('12345678', 10)
    
    const results = {
      users: { created: 0, updated: 0, errors: [] as string[] },
      companies: { created: 0, updated: 0, errors: [] as string[] },
      company_users: { created: 0, skipped: 0, errors: [] as string[] },
    }
    
    // 1. Seed users
    for (const user of DEMO_USERS) {
      // All users get the same demo password: 12345678
      const { error } = await supabase
        .from('users')
        .upsert({
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          phone: user.phone,
          password_hash: demoPasswordHash,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'id' })
      
      if (error) {
        results.users.errors.push(`${user.email}: ${error.message}`)
      } else {
        results.users.created++
      }
    }
    
    // 2. Seed companies
    for (const company of DEMO_COMPANIES) {
      const { error } = await supabase
        .from('companies')
        .upsert({
          id: company.id,
          name: company.name,
          nip: company.nip,
          status: company.status,
          city: company.city,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'id' })
      
      if (error) {
        results.companies.errors.push(`${company.name}: ${error.message}`)
      } else {
        results.companies.created++
      }
    }
    
    // 3. Seed company_users
    for (const cu of DEMO_COMPANY_USERS) {
      // Check if already exists
      const { data: existing } = await supabase
        .from('company_users')
        .select('id')
        .eq('user_id', cu.user_id)
        .eq('company_id', cu.company_id)
        .single()
      
      if (existing) {
        results.company_users.skipped++
        continue
      }
      
      const id = `cu-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
      
      const { error } = await supabase
        .from('company_users')
        .insert({
          id,
          user_id: cu.user_id,
          company_id: cu.company_id,
          role: cu.role,
          created_at: new Date().toISOString(),
        })
      
      if (error) {
        results.company_users.errors.push(`${cu.user_id}-${cu.company_id}: ${error.message}`)
      } else {
        results.company_users.created++
      }
    }
    
    return NextResponse.json({
      success: true,
      message: 'Demo data seeded successfully',
      results,
    })
  } catch (error) {
    console.error('[seed-demo] Error:', error)
    return NextResponse.json(
      { success: false, error: 'Failed to seed demo data' },
      { status: 500 }
    )
  }
}

export async function GET() {
  return NextResponse.json({
    message: 'Use POST to seed demo data',
    data: {
      users: DEMO_USERS.length,
      companies: DEMO_COMPANIES.length,
      company_users: DEMO_COMPANY_USERS.length,
    }
  })
}

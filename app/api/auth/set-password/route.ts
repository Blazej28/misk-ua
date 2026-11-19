import { NextRequest, NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { createServiceRoleClient } from '@/lib/supabase/server'

// POST - wygeneruj hash i zaktualizuj hasło użytkownika (tylko do użytku wewnętrznego/testowego)
export async function POST(request: NextRequest) {
  // Zabezpieczenie: wcześniej każdy mógł zmienić hasło dowolnego konta.
  // Teraz wymagany jest nagłówek x-admin-secret zgodny z ADMIN_API_SECRET.
  const secret = process.env.ADMIN_API_SECRET
  if (!secret || request.headers.get('x-admin-secret') !== secret) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  try {
    const body = await request.json()
    const { email, password } = body

    if (!email || !password) {
      return NextResponse.json({ error: 'Missing email or password' }, { status: 400 })
    }

    // Generate bcrypt hash
    const salt = await bcrypt.genSalt(10)
    const passwordHash = await bcrypt.hash(password, salt)

    // Update user in database
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase
      .from('users')
      .update({ password_hash: passwordHash })
      .eq('email', email)
      .select('id, email, name')
      .single()

    if (error) {
      console.error('[v0] Error updating password:', error)
      return NextResponse.json({ error: 'User not found or update failed' }, { status: 404 })
    }

    return NextResponse.json({ 
      success: true, 
      message: `Password updated for ${data.email}`,
      user: data
    })
  } catch (error) {
    console.error('[v0] Set password error:', error)
    return NextResponse.json({ error: 'Failed to set password' }, { status: 500 })
  }
}

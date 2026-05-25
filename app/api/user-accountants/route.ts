import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

// GET - pobierz księgowe użytkownika lub klientów księgowej
export async function GET(request: NextRequest) {
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const userId = searchParams.get('userId')
  const accountantId = searchParams.get('accountantId')
  const unassigned = searchParams.get('unassigned')

  // Pobierz klientów dla księgowej
  if (accountantId) {
    try {
      // Najpierw pobierz kody referral tej księgowej
      const { data: codes, error: codesError } = await supabase
        .from('accountant_referral_codes')
        .select('code')
        .eq('accountant_user_id', accountantId)
      
      if (codesError) {
        console.error('[v0] Error fetching codes:', codesError)
        return NextResponse.json({ success: true, clients: [] })
      }
      
      if (!codes || codes.length === 0) {
        return NextResponse.json({ success: true, clients: [] })
      }
      
      const codeValues = codes.map(c => c.code)
      
      // Pobierz użytkowników którzy użyli tych kodów
      const { data: clients, error } = await supabase
        .from('users')
        .select('id, name, email, phone, role, referred_by_code, created_at')
        .in('referred_by_code', codeValues)
        .order('created_at', { ascending: false })
      
      if (error) {
        console.error('[v0] Error fetching clients:', error)
        return NextResponse.json({ success: false, error: 'Failed to fetch clients' }, { status: 500 })
      }

      return NextResponse.json({ success: true, clients: clients || [] })
    } catch (error) {
      console.error('[v0] Error in GET /api/user-accountants (accountantId):', error)
      return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 })
    }
  }

  // Pobierz nieprzypisane firmy (dla admina) - firmy bez księgowej w company_users
  if (unassigned === 'true') {
    try {
      // Pobierz firmy które nie mają żadnego użytkownika z rolą accountant
      const { data: companies, error } = await supabase
        .from('companies')
        .select(`
          id, 
          name, 
          nip, 
          status,
          company_users!inner(role)
        `)
        .eq('status', 'active')
        .not('company_users.role', 'eq', 'accountant')
      
      if (error) {
        console.error('[v0] Error fetching unassigned companies:', error)
        // Fallback - pobierz wszystkie aktywne firmy
        const { data: allCompanies } = await supabase
          .from('companies')
          .select('id, name, nip, status')
          .eq('status', 'active')
        
        return NextResponse.json({ success: true, companies: allCompanies || [] })
      }
      
      return NextResponse.json({ success: true, companies: companies || [] })
    } catch (error) {
      console.error('[v0] Error in GET /api/user-accountants (unassigned):', error)
      return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 })
    }
  }

  if (!userId) {
    return NextResponse.json(
      { success: false, error: 'userId or accountantId is required' },
      { status: 400 }
    )
  }

  try {
    const { data: accountants, error } = await supabase
      .from('user_accountants')
      .select(`
        id,
        is_primary,
        is_locked,
        created_at,
        accountant:users!accountant_user_id (
          id,
          name,
          email,
          phone
        )
      `)
      .eq('user_id', userId)
      .order('is_primary', { ascending: false })
      .order('created_at', { ascending: true })

    if (error) {
      console.error('[v0] Error fetching user accountants:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to fetch accountants' },
        { status: 500 }
      )
    }

    return NextResponse.json({ success: true, accountants })
  } catch (error) {
    console.error('[v0] Error in GET /api/user-accountants:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}

// POST - dodaj księgową do użytkownika (używane przy rejestracji przez link)
export async function POST(request: NextRequest) {
  const supabase = createServiceRoleClient()

  try {
    const body = await request.json()
    const { userId, accountantUserId, referralCodeId, isPrimary, isLocked } = body

    if (!userId || !accountantUserId) {
      return NextResponse.json(
        { success: false, error: 'userId and accountantUserId are required' },
        { status: 400 }
      )
    }

    // Sprawdź czy powiązanie już istnieje
    const { data: existing } = await supabase
      .from('user_accountants')
      .select('id')
      .eq('user_id', userId)
      .eq('accountant_user_id', accountantUserId)
      .single()

    if (existing) {
      return NextResponse.json(
        { success: false, error: 'This accountant is already assigned to this user' },
        { status: 409 }
      )
    }

    // Utwórz powiązanie
    const { data: userAccountant, error } = await supabase
      .from('user_accountants')
      .insert({
        user_id: userId,
        accountant_user_id: accountantUserId,
        referral_code_id: referralCodeId || null,
        is_primary: isPrimary ?? false,
        is_locked: isLocked ?? false,
      })
      .select()
      .single()

    if (error) {
      console.error('[v0] Error creating user-accountant relation:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to assign accountant' },
        { status: 500 }
      )
    }

    // Jeśli był użyty kod referral, zwiększ licznik użyć
    if (referralCodeId) {
      await supabase.rpc('increment_referral_uses', { code_id: referralCodeId })
    }

    return NextResponse.json({ success: true, userAccountant })
  } catch (error) {
    console.error('[v0] Error in POST /api/user-accountants:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}

// DELETE - usuń księgową (tylko niezablokowane)
export async function DELETE(request: NextRequest) {
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')

  if (!id) {
    return NextResponse.json(
      { success: false, error: 'id is required' },
      { status: 400 }
    )
  }

  try {
    // Sprawdź czy powiązanie jest zablokowane
    const { data: relation } = await supabase
      .from('user_accountants')
      .select('is_locked')
      .eq('id', id)
      .single()

    if (relation?.is_locked) {
      return NextResponse.json(
        { success: false, error: 'Cannot remove primary accountant assigned via referral link' },
        { status: 403 }
      )
    }

    const { error } = await supabase
      .from('user_accountants')
      .delete()
      .eq('id', id)

    if (error) {
      console.error('[v0] Error deleting user-accountant relation:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to remove accountant' },
        { status: 500 }
      )
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[v0] Error in DELETE /api/user-accountants:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}

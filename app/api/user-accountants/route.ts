import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

// GET - pobierz księgowe użytkownika
export async function GET(request: NextRequest) {
  const supabase = await createClient()
  const { searchParams } = new URL(request.url)
  const userId = searchParams.get('userId')

  if (!userId) {
    return NextResponse.json(
      { success: false, error: 'userId is required' },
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
  const supabase = await createClient()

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
  const supabase = await createClient()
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

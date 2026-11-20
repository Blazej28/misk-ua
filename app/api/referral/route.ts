import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { nanoid } from 'nanoid'
import { requireSelf, requireSuperAdminUser, requireUser } from '@/lib/auth/company-access'

// GET - pobierz kody referral
export async function GET(request: NextRequest) {
  {
    const __sp = new URL(request.url).searchParams
    const __s = __sp.get('all') === 'true' ? await requireSuperAdminUser() : await requireSelf(__sp.get('accountantUserId'))
    if (__s.error) return __s.error
  }
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const accountantUserId = searchParams.get('accountantUserId')
  const allCodes = searchParams.get('all') === 'true' // Pobierz wszystkie kody (tylko dla admin)

  try {
    let query = supabase
      .from('accountant_referral_codes')
      .select(`
        *,
        users:accountant_user_id(id, name, email)
      `)
      .order('created_at', { ascending: false })

    // Jeśli `all=true` pobierz wszystkie kody, inaczej filtruj dla konkretnego księgowego
    if (!allCodes && !accountantUserId) {
      return NextResponse.json(
        { success: false, error: 'accountantUserId is required' },
        { status: 400 }
      )
    }

    if (!allCodes) {
      query = query.eq('accountant_user_id', accountantUserId)
    }

    const { data: codes, error } = await query

    if (error) {
      console.error('[v0] Error fetching referral codes:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to fetch referral codes' },
        { status: 500 }
      )
    }

    return NextResponse.json({ success: true, codes })
  } catch (error) {
    console.error('[v0] Error in GET /api/referral:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}

// POST - utwórz nowy kod referral
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __s = await requireSelf(__b?.accountantUserId)
  if (__s.error) return __s.error
  const supabase = createServiceRoleClient()

  try {
    const body = await request.json()
    const { accountantUserId, name, expiresAt } = body

    if (!accountantUserId) {
      return NextResponse.json(
        { success: false, error: 'accountantUserId is required' },
        { status: 400 }
      )
    }

    // Generuj unikalny 8-znakowy kod
    const code = nanoid(8).toUpperCase()

    const { data: newCode, error } = await supabase
      .from('accountant_referral_codes')
      .insert({
        accountant_user_id: accountantUserId,
        code,
        name: name || null,
        expires_at: expiresAt || null,
      })
      .select()
      .single()

    if (error) {
      console.error('[v0] Error creating referral code:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to create referral code' },
        { status: 500 }
      )
    }

    return NextResponse.json({ success: true, code: newCode })
  } catch (error) {
    console.error('[v0] Error in POST /api/referral:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}
// PATCH - suspend/resume kod lub edytuj
export async function PATCH(request: NextRequest) {
  {
    const __u = await requireUser()
    if (__u.error) return __u.error
    const __b = await request.clone().json().catch(() => ({}))
    if (__u.user.role !== 'super_admin') {
      const { data: __c } = await createServiceRoleClient().from('accountant_referral_codes').select('accountant_user_id').eq('id', __b?.codeId ?? '').maybeSingle()
      if (!__c || __c.accountant_user_id !== __u.user.id) {
        return NextResponse.json({ success: false, error: 'Brak dostępu' }, { status: 403 })
      }
    }
  }
  const supabase = createServiceRoleClient()

  try {
    const body = await request.json()
    const { codeId, is_active, name } = body

    if (!codeId) {
      return NextResponse.json(
        { success: false, error: 'codeId is required' },
        { status: 400 }
      )
    }

    const updateData: Record<string, any> = {}
    if (is_active !== undefined) updateData.is_active = is_active
    if (name !== undefined) updateData.name = name

    const { data: updated, error } = await supabase
      .from('accountant_referral_codes')
      .update(updateData)
      .eq('id', codeId)
      .select()
      .single()

    if (error) {
      console.error('[v0] Error updating referral code:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to update referral code' },
        { status: 500 }
      )
    }

    return NextResponse.json({ success: true, code: updated })
  } catch (error) {
    console.error('[v0] Error in PATCH /api/referral:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}



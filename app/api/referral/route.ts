import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { nanoid } from 'nanoid'

// GET - pobierz kody referral dla księgowej
export async function GET(request: NextRequest) {
  const supabase = await createClient()
  const { searchParams } = new URL(request.url)
  const accountantUserId = searchParams.get('accountantUserId')

  if (!accountantUserId) {
    return NextResponse.json(
      { success: false, error: 'accountantUserId is required' },
      { status: 400 }
    )
  }

  try {
    const { data: codes, error } = await supabase
      .from('accountant_referral_codes')
      .select('*')
      .eq('accountant_user_id', accountantUserId)
      .eq('is_active', true)
      .order('created_at', { ascending: false })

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
  const supabase = await createClient()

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

// DELETE - dezaktywuj kod referral
export async function DELETE(request: NextRequest) {
  const supabase = await createClient()
  const { searchParams } = new URL(request.url)
  const codeId = searchParams.get('codeId')

  if (!codeId) {
    return NextResponse.json(
      { success: false, error: 'codeId is required' },
      { status: 400 }
    )
  }

  try {
    const { error } = await supabase
      .from('accountant_referral_codes')
      .update({ is_active: false })
      .eq('id', codeId)

    if (error) {
      console.error('[v0] Error deactivating referral code:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to deactivate referral code' },
        { status: 500 }
      )
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[v0] Error in DELETE /api/referral:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}

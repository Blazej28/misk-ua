import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

// GET - walidacja kodu referral (dla strony rejestracji)
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const supabase = createServiceRoleClient()
  const { code } = await params

  if (!code) {
    return NextResponse.json({ success: false, error: 'Code is required' }, { status: 400 })
  }

  try {
    const { data: referralCode, error } = await supabase
      .from('accountant_referral_codes')
      .select(
        `
        code, expires_at,
        accountant:users!accountant_user_id (
          name
        )
      `,
      )
      .eq('code', code.toUpperCase())
      .eq('is_active', true)
      .single()

    if (error || !referralCode) {
      return NextResponse.json({ success: false, error: 'Invalid or expired referral code' }, { status: 404 })
    }

    // Sprawdź czy kod nie wygasł
    if (referralCode.expires_at && new Date(referralCode.expires_at) < new Date()) {
      return NextResponse.json({ success: false, error: 'Referral code has expired' }, { status: 410 })
    }

    return NextResponse.json({
      success: true,
      valid: true,
      referralCode: { code: referralCode.code },
      // Publicznie tylko imię i nazwisko księgowej – bez e-maila i id (przegląd 15.12, D-L10)
      accountant: { name: (referralCode.accountant as { name?: string } | null)?.name ?? '' },
    })
  } catch (error) {
    console.error('Error validating referral code:', error)
    return apiError(500, 'server')
  }
}

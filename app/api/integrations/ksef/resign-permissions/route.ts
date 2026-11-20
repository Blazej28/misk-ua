import { createServiceRoleClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'

export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'ksef' })
  if (__g.error) return __g.error
  try {
    const body = await request.json()
    const { company_id } = body

    if (!company_id) {
      return NextResponse.json(
        { success: false, error: 'Brakuje company_id' },
        { status: 400 }
      )
    }

    const supabase = createServiceRoleClient()

    // Update integration status to not_connected
    const { error } = await supabase
      .from('ksef_integrations')
      .update({
        connection_status: 'not_connected',
        permission_granted_at: null,
      })
      .eq('company_id', company_id)

    if (error) {
      console.error('[resign-permissions] Error:', error)
      return NextResponse.json(
        { success: false, error: 'Nie udało się cofnąć uprawnień' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
    })
  } catch (error) {
    console.error('[resign-permissions] Unexpected error:', error)
    return NextResponse.json(
      { success: false, error: 'Wewnętrzny błąd serwera' },
      { status: 500 }
    )
  }
}

import { createServiceRoleClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'

export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'ksef' })
  if (__g.error) return __g.error
  try {
    const body = await request.json()
    const {
      company_id,
      permission_type,
      nip,
      full_name,
      can_issue_invoices,
      can_issue_invoices_delegate,
      can_review_invoices,
      can_review_invoices_delegate,
    } = body

    if (!company_id || !nip || !full_name) {
      return NextResponse.json(
        { success: false, error: 'Brakuje wymaganych pól' },
        { status: 400 }
      )
    }

    const supabase = createServiceRoleClient()

    // Update or create integration
    const { data: integration, error } = await supabase
      .from('ksef_integrations')
      .upsert({
        company_id,
        nip,
        permission_type,
        can_issue_invoices,
        can_issue_invoices_delegate,
        can_review_invoices,
        can_review_invoices_delegate,
        permission_granted_at: new Date().toISOString(),
        connection_status: 'connected',
      })
      .select()
      .single()

    if (error) {
      console.error('[grant-permissions] Error:', error)
      return NextResponse.json(
        { success: false, error: 'Nie udało się zapisać uprawnień' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      integration,
    })
  } catch (error) {
    console.error('[grant-permissions] Unexpected error:', error)
    return NextResponse.json(
      { success: false, error: 'Wewnętrzny błąd serwera' },
      { status: 500 }
    )
  }
}

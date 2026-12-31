import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

// POST /api/notifications/{id}/forward
// Prześlij powiadomienie do innej osoby z firmy
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: __id } = await params
  const __g = await requireRowCompanyAccess('client_notifications', __id, { write: false })
  if (__g.error) return __g.error
  const { id } = await params
  const supabase = createServiceRoleClient()
  const notificationId = id

  try {
    const { forwarded_to_id } = await request.json()
    const forwarded_by_id = __g.access.user.id

    if (!forwarded_to_id || !forwarded_by_id) {
      return NextResponse.json({ error: 'Missing forwarded_to_id or forwarded_by_id' }, { status: 400 })
    }

    // Pobierz oryginalne powiadomienie
    const { data: notification, error: fetchError } = await supabase
      .from('client_notifications')
      .select('*')
      .eq('id', notificationId)
      .single()

    if (fetchError || !notification) {
      return NextResponse.json({ error: 'Notification not found' }, { status: 404 })
    }

    // Przekazać dalej może osoba, do której powiadomienie trafiło, albo Właściciel/Administrator (przegląd 15.12, D-L8)
    const me = __g.access.user.id
    const roles = __g.access.roles ?? (__g.access.role ? [__g.access.role] : [])
    const mine = !notification.assigned_to || notification.assigned_to === me || notification.forwarded_to === me
    if (!mine && !__g.access.isSuperAdmin && !roles.some(r => r === 'company_owner' || r === 'company_admin'))
      return NextResponse.json({ error: 'To powiadomienie jest przypisane do innej osoby' }, { status: 403 })

    // Sprawdź czy osoba do forwarding istnieje w firmie
    const { data: teamMember, error: teamError } = await supabase
      .from('company_users')
      .select('id, user_id, role')
      .eq('company_id', notification.company_id)
      .eq('user_id', forwarded_to_id)
      .single()

    if (teamError || !teamMember) {
      return NextResponse.json({ error: 'Team member not found in company' }, { status: 404 })
    }

    // Zaktualizuj powiadomienie z informacją o forwarding
    const { data: updated, error: updateError } = await supabase
      .from('client_notifications')
      .update({
        forwarded_to: forwarded_to_id,
        forwarded_by: forwarded_by_id,
        forwarded_at: new Date().toISOString(),
        status: 'forwarded',
      })
      .eq('id', notificationId)
      .select()
      .single()

    if (updateError) {
      return NextResponse.json(
        { error: safeErrorText(updateError?.message) },
        { status: safeErrorStatus(updateError?.message) },
      )
    }

    return NextResponse.json({
      success: true,
      notification: updated,
      message: `Powiadomienie przesłane do ${teamMember.user_id}`,
    })
  } catch (error) {
    console.error('Forward notification error:', error)
    return NextResponse.json({ error: 'Failed to forward notification' }, { status: 500 })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireRowCompanyAccess } from '@/lib/auth/company-access'

// GET /api/notifications?company_id=xxx&user_id=xxx&status=unread
// Pobiera powiadomienia dla użytkownika/firmy (z filtrowaniem czy powiadomienie jest dla niego)
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('company_id'))
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const company_id = searchParams.get('company_id')
  const user_id = searchParams.get('user_id')
  const status = searchParams.get('status') // 'unread' | 'read' | 'all'

  if (!company_id) {
    return NextResponse.json(
      { error: 'Missing company_id parameter' },
      { status: 400 }
    )
  }

  try {
    let query = supabase
      .from('client_notifications')
      .select('*')
      .eq('company_id', company_id)
      .order('created_at', { ascending: false })

    // Filtruj powiadomienia:
    // 1. Powiadomienia bez assigned_to (dla wszystkich)
    // 2. Powiadomienia przypisane do bieżącego użytkownika
    // 3. Powiadomienia przesłane do bieżącego użytkownika
    if (user_id) {
      query = query.or(
        `assigned_to.is.null,` +
        `assigned_to.eq.${user_id},` +
        `forwarded_to.eq.${user_id}`
      )
    }

    if (status && status !== 'all') {
      query = query.eq('status', status)
    }

    const { data: notifications, error } = await query.limit(50)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    // Policz nieprzeczytane
    let unreadQuery = supabase
      .from('client_notifications')
      .select('*', { count: 'exact', head: true })
      .eq('company_id', company_id)
      .eq('status', 'unread')

    if (user_id) {
      unreadQuery = unreadQuery.or(
        `assigned_to.is.null,` +
        `assigned_to.eq.${user_id},` +
        `forwarded_to.eq.${user_id}`
      )
    }

    const { count: unreadCount } = await unreadQuery

    return NextResponse.json({
      notifications,
      unread_count: unreadCount || 0,
    })

  } catch (error) {
    console.error('[v0] Get notifications error:', error)
    return NextResponse.json(
      { error: 'Failed to get notifications' },
      { status: 500 }
    )
  }
}

// PATCH /api/notifications
// Oznacza powiadomienia jako przeczytane lub zmienia status
export async function PATCH(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  for (const __id of Array.isArray(__b?.notification_ids) ? __b.notification_ids : []) {
    const __g = await requireRowCompanyAccess('client_notifications', String(__id))
    if (__g.error) return __g.error
  }
  const supabase = createServiceRoleClient()
  
  try {
    const { notification_ids, status = 'read' } = await request.json()

    if (!notification_ids || !Array.isArray(notification_ids)) {
      return NextResponse.json(
        { error: 'Missing notification_ids array' },
        { status: 400 }
      )
    }

    const { error } = await supabase
      .from('client_notifications')
      .update({ 
        status,
        read_at: status === 'read' ? new Date().toISOString() : null 
      })
      .in('id', notification_ids)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true, updated: notification_ids.length })

  } catch (error) {
    console.error('[v0] Update notifications error:', error)
    return NextResponse.json(
      { error: 'Failed to update notifications' },
      { status: 500 }
    )
  }
}

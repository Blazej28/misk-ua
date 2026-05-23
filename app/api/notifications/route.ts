import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// GET /api/notifications?company_id=xxx&user_id=xxx&status=unread
// Pobiera powiadomienia dla użytkownika/firmy
export async function GET(request: NextRequest) {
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

    if (user_id) {
      query = query.or(`user_id.eq.${user_id},user_id.is.null`)
    }

    if (status && status !== 'all') {
      query = query.eq('status', status)
    }

    const { data: notifications, error } = await query.limit(50)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    // Policz nieprzeczytane
    const { count: unreadCount } = await supabase
      .from('client_notifications')
      .select('*', { count: 'exact', head: true })
      .eq('company_id', company_id)
      .eq('status', 'unread')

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
// Oznacza powiadomienia jako przeczytane
export async function PATCH(request: NextRequest) {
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

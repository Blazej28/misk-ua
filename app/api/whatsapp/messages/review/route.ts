import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess, requireUser } from '@/lib/auth/company-access'

export async function POST(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __g = await requireRowCompanyAccess('whatsapp_messages', __b?.messageId, { module: 'whatsapp', write: true })
  if (__g.error) return __g.error
  try {
    const body = await request.json()
    const { messageId, reviewType, checked } = body
    // Kto sprawdził – zawsze z sesji, nie z przeglądarki (przegląd 15.12, F-9)
    const userId = __g.access.user.id

    // Validate required fields
    if (!messageId || !reviewType || typeof checked !== 'boolean') {
      return NextResponse.json(
        { success: false, error: 'Brakuje wymaganych pól: messageId, reviewType, checked' },
        { status: 400 },
      )
    }

    // Validate reviewType
    if (!['message', 'attachment', 'ai_response'].includes(reviewType)) {
      return NextResponse.json(
        { success: false, error: 'Nieprawidlowy reviewType. Dozwolone: message, attachment, ai_response' },
        { status: 400 },
      )
    }

    const supabase = createServiceRoleClient()

    // Build update object based on reviewType
    const now = new Date().toISOString()
    let updateData: Record<string, unknown> = {}

    switch (reviewType) {
      case 'message':
        updateData = {
          is_read: checked,
          is_reviewed: checked,
          reviewed_by: checked ? userId : null,
          reviewed_at: checked ? now : null,
        }
        break

      case 'attachment':
        updateData = {
          attachment_reviewed: checked,
          attachment_reviewed_by: checked ? userId : null,
          attachment_reviewed_at: checked ? now : null,
        }
        break

      case 'ai_response':
        updateData = {
          ai_response_reviewed: checked,
          ai_response_reviewed_by: checked ? userId : null,
          ai_response_reviewed_at: checked ? now : null,
        }
        break
    }

    // Update the message
    const { error } = await supabase.from('whatsapp_messages').update(updateData).eq('id', messageId)

    if (error) {
      console.error('[whatsapp/review] Update error:', error)
      return NextResponse.json({ success: false, error: 'Nie udalo sie zaktualizowac wiadomosci' }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[whatsapp/review] Error:', error)
    return NextResponse.json({ success: false, error: 'Wystapil blad serwera' }, { status: 500 })
  }
}

// Bulk review - mark multiple messages as reviewed
export async function PUT(request: NextRequest) {
  {
    const __b = await request
      .clone()
      .json()
      .catch(() => ({}))
    const __u = await requireUser()
    if (__u.error) return __u.error
    for (const __id of Array.isArray(__b?.messageIds) ? __b.messageIds : []) {
      const __g = await requireRowCompanyAccess('whatsapp_messages', String(__id), { module: 'whatsapp', write: true })
      if (__g.error) return __g.error
    }
  }
  try {
    const body = await request.json()
    const { messageIds, reviewType, checked } = body
    const me = await requireUser()
    if (me.error) return me.error
    const userId = me.user.id

    if (!Array.isArray(messageIds) || messageIds.length === 0 || !reviewType || typeof checked !== 'boolean') {
      return NextResponse.json({ success: false, error: 'Brakuje wymaganych pol' }, { status: 400 })
    }

    const supabase = createServiceRoleClient()
    const now = new Date().toISOString()
    let updateData: Record<string, unknown> = {}

    switch (reviewType) {
      case 'message':
        updateData = {
          is_read: checked,
          is_reviewed: checked,
          reviewed_by: checked ? userId : null,
          reviewed_at: checked ? now : null,
        }
        break

      case 'attachment':
        updateData = {
          attachment_reviewed: checked,
          attachment_reviewed_by: checked ? userId : null,
          attachment_reviewed_at: checked ? now : null,
        }
        break

      case 'ai_response':
        updateData = {
          ai_response_reviewed: checked,
          ai_response_reviewed_by: checked ? userId : null,
          ai_response_reviewed_at: checked ? now : null,
        }
        break
    }

    const { error } = await supabase.from('whatsapp_messages').update(updateData).in('id', messageIds)

    if (error) {
      console.error('[whatsapp/review] Bulk update error:', error)
      return NextResponse.json({ success: false, error: 'Nie udalo sie zaktualizowac wiadomosci' }, { status: 500 })
    }

    return NextResponse.json({ success: true, updated: messageIds.length })
  } catch (error) {
    console.error('[whatsapp/review] Error:', error)
    return NextResponse.json({ success: false, error: 'Wystapil blad serwera' }, { status: 500 })
  }
}

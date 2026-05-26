import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { messageId, reviewType, checked, userId } = body

    // Validate required fields
    if (!messageId || !reviewType || typeof checked !== 'boolean') {
      return NextResponse.json(
        { success: false, error: 'Brakuje wymaganych pól: messageId, reviewType, checked' },
        { status: 400 }
      )
    }

    // Validate reviewType
    if (!['message', 'attachment', 'ai_response'].includes(reviewType)) {
      return NextResponse.json(
        { success: false, error: 'Nieprawidlowy reviewType. Dozwolone: message, attachment, ai_response' },
        { status: 400 }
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
          reviewed_at: checked ? now : null
        }
        break

      case 'attachment':
        updateData = {
          attachment_reviewed: checked,
          attachment_reviewed_by: checked ? userId : null,
          attachment_reviewed_at: checked ? now : null
        }
        break

      case 'ai_response':
        updateData = {
          ai_response_reviewed: checked,
          ai_response_reviewed_by: checked ? userId : null,
          ai_response_reviewed_at: checked ? now : null
        }
        break
    }

    // Update the message
    const { error } = await supabase
      .from('whatsapp_messages')
      .update(updateData)
      .eq('id', messageId)

    if (error) {
      console.error('[whatsapp/review] Update error:', error)
      return NextResponse.json(
        { success: false, error: 'Nie udalo sie zaktualizowac wiadomosci' },
        { status: 500 }
      )
    }

    return NextResponse.json({ success: true })

  } catch (error) {
    console.error('[whatsapp/review] Error:', error)
    return NextResponse.json(
      { success: false, error: 'Wystapil blad serwera' },
      { status: 500 }
    )
  }
}

// Bulk review - mark multiple messages as reviewed
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json()
    const { messageIds, reviewType, checked, userId } = body

    if (!Array.isArray(messageIds) || messageIds.length === 0 || !reviewType || typeof checked !== 'boolean') {
      return NextResponse.json(
        { success: false, error: 'Brakuje wymaganych pol' },
        { status: 400 }
      )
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
          reviewed_at: checked ? now : null
        }
        break

      case 'attachment':
        updateData = {
          attachment_reviewed: checked,
          attachment_reviewed_by: checked ? userId : null,
          attachment_reviewed_at: checked ? now : null
        }
        break

      case 'ai_response':
        updateData = {
          ai_response_reviewed: checked,
          ai_response_reviewed_by: checked ? userId : null,
          ai_response_reviewed_at: checked ? now : null
        }
        break
    }

    const { error } = await supabase
      .from('whatsapp_messages')
      .update(updateData)
      .in('id', messageIds)

    if (error) {
      console.error('[whatsapp/review] Bulk update error:', error)
      return NextResponse.json(
        { success: false, error: 'Nie udalo sie zaktualizowac wiadomosci' },
        { status: 500 }
      )
    }

    return NextResponse.json({ success: true, updated: messageIds.length })

  } catch (error) {
    console.error('[whatsapp/review] Error:', error)
    return NextResponse.json(
      { success: false, error: 'Wystapil blad serwera' },
      { status: 500 }
    )
  }
}

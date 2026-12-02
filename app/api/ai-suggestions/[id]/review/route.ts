import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'

// PATCH - Review/approve AI suggestion
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  const { id } = await params
  const supabase = createServiceRoleClient()
  
  try {
    const suggestionId = id
    const body = await request.json().catch(() => ({}))
    const { status, user_id, notes } = body

    if (!status || !['approved', 'rejected', 'applied'].includes(status)) {
      return NextResponse.json(
        { success: false, error: 'Valid status is required (approved, rejected, applied)' },
        { status: 400 }
      )
    }

    // Pobierz sugestię
    const { data: suggestion, error: fetchError } = await supabase
      .from('ai_suggestions')
      .select('*')
      .eq('id', suggestionId)
      .single()

    if (fetchError || !suggestion) {
      return NextResponse.json(
        { success: false, error: 'Suggestion not found' },
        { status: 404 }
      )
    }

    // Aktualizuj status sugestii
    const updateData: any = {
      status,
      reviewed_at: new Date().toISOString(),
      reviewed_by: user_id,
    }

    if (notes) updateData.review_notes = notes

    const { data: updated, error: updateError } = await supabase
      .from('ai_suggestions')
      .update(updateData)
      .eq('id', suggestionId)
      .select()
      .single()

    if (updateError) {
      console.error('[v0] Error updating AI suggestion:', updateError)
      return NextResponse.json(
        { success: false, error: 'Failed to update suggestion' },
        { status: 500 }
      )
    }

    console.log('[v0] AI suggestion reviewed:', {
      id: suggestionId,
      status,
      reviewed_by: user_id,
    })

    return NextResponse.json({
      success: true,
      data: updated,
      message: `Sugestia oznaczona jako ${status}`,
    })
  } catch (error) {
    console.error('[v0] Error in PATCH AI suggestion:', error)
    return NextResponse.json(
      { success: false, error: 'Server error' },
      { status: 500 }
    )
  }
}

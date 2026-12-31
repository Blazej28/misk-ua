import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** DELETE /api/comments/[id] – usuwa własny komentarz (superadmin każdy). */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('record_comments', id, { write: false }) // własny komentarz
  if (g.error) return g.error
  const sb = createServiceRoleClient()
  const { data: c } = await sb.from('record_comments').select('author_id').eq('id', id).maybeSingle()
  if (!c) return apiError(404, 'not_found')
  if (c.author_id !== g.access.user.id && !g.access.isSuperAdmin)
    return NextResponse.json({ error: 'Usunąć można tylko własny komentarz' }, { status: 403 })
  const { error } = await sb.from('record_comments').update({ deleted_at: new Date().toISOString() }).eq('id', id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}

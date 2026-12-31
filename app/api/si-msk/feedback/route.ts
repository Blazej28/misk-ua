import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess, requireUser } from '@/lib/auth/company-access'
import { canUseSiMsk, SI_MSK_FORBIDDEN } from '@/lib/si-msk/scope'

export const dynamic = 'force-dynamic'

/**
 * POST /api/si-msk/feedback { answerId, rating: 1 | -1 | null, comment? }
 * Łapka w górę / w dół i komentarz pod odpowiedzią MiSKi. Ocenić można tylko własną odpowiedź,
 * w firmie, do której nadal ma się dostęp (firma brana z bazy, nie z żądania).
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = await request.json().catch(() => null)
  const answerId = typeof body?.answerId === 'string' ? body.answerId : ''
  if (!/^[0-9a-f-]{36}$/.test(answerId)) return jsonError(404, 'Nie znaleziono odpowiedzi')
  const rating = body?.rating === 1 || body?.rating === -1 ? body.rating : body?.rating === null ? null : undefined
  const comment =
    typeof body?.comment === 'string'
      ? body.comment
          .replace(/\u0000/g, '')
          .trim()
          .slice(0, 2000)
      : undefined
  if (rating === undefined && comment === undefined) return jsonError(400, 'Brak oceny')

  const supabase = createServiceRoleClient()
  const { data: row } = await supabase
    .from('ai_assistant_answers')
    .select('id, company_id, user_id')
    .eq('id', answerId)
    .maybeSingle()
  if (!row || row.user_id !== u.user.id) return jsonError(404, 'Nie znaleziono odpowiedzi')
  const g = await requireCompanyAccess(row.company_id, { module: 'si_msk', write: false })
  if (g.error) return g.error
  if (!canUseSiMsk(g.access.role, g.access.isSuperAdmin)) return jsonError(403, SI_MSK_FORBIDDEN)

  const patch: Record<string, unknown> = { rated_at: new Date().toISOString() }
  if (rating !== undefined) patch.rating = rating
  if (comment !== undefined) patch.comment = comment || null
  // łapka w dół albo komentarz = do sprawdzenia przez superadmina
  if (rating === -1 || comment) patch.reviewed_at = null
  const { error } = await supabase
    .from('ai_assistant_answers')
    .update(patch)
    .eq('id', answerId)
    .eq('user_id', u.user.id)
  if (error) return jsonError(500, 'Nie udało się zapisać oceny')
  return NextResponse.json({ success: true })
}

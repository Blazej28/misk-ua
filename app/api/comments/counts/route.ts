import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isCommentTarget, type CommentCounts } from '@/lib/comments/core'
import { commentAccessForCompany } from '@/lib/comments/server'

export const dynamic = 'force-dynamic'

/** GET /api/comments/counts?company_id=…&type=… – liczniki komentarzy do list faktur i dokumentów. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const type = sp.get('type')
  const companyId = sp.get('company_id')
  if (!isCommentTarget(type)) return NextResponse.json({ error: 'Zły typ' }, { status: 400 })
  const g = await commentAccessForCompany(type, companyId)
  if (g.error) return g.error
  let q = createServiceRoleClient()
    .from('record_comments')
    .select('target_id, visibility')
    .eq('company_id', companyId!)
    .eq('target_type', type)
    .is('deleted_at', null)
    .limit(10000)
  if (!g.internal) q = q.eq('visibility', 'client')
  const { data, error } = await q
  // Przed uruchomieniem migracji 108: po prostu bez liczników
  if (error) return NextResponse.json({ counts: {}, can_internal: g.internal })
  const counts: Record<string, CommentCounts> = {}
  for (const r of data ?? []) {
    const c = (counts[String(r.target_id)] ??= { client: 0, internal: 0 })
    if (r.visibility === 'internal') c.internal++
    else c.client++
  }
  return NextResponse.json({ counts, can_internal: g.internal })
}

import { NextRequest, NextResponse } from 'next/server'
import { allRows } from '@/lib/supabase/fetch-all'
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
  // Przy operacjach bankowych dokładamy ostatni komentarz (podgląd opisu w wierszu historii)
  const withLast = type === 'bank_tx'
  const read = (cols: string) => {
    let q = createServiceRoleClient()
      .from('record_comments')
      .select(cols)
      .eq('company_id', companyId!)
      .eq('target_type', type)
      .is('deleted_at', null)
      .order('created_at')
    if (!g.internal) q = q.eq('visibility', 'client')
    return allRows<unknown>(q)
  }
  let { data, error } = await read(
    withLast ? 'target_id, visibility, body, tag, author_name, created_at' : 'target_id, visibility',
  )
  if (error && withLast) ({ data, error } = await read('target_id, visibility, body, author_name, created_at'))
  // Przed uruchomieniem migracji 108: po prostu bez liczników
  if (error) return NextResponse.json({ counts: {}, can_internal: g.internal })
  const counts: Record<string, CommentCounts> = {}
  type Row = {
    target_id: string
    visibility: string
    body?: string
    tag?: string | null
    author_name?: string | null
    created_at?: string
  }
  for (const r of (data ?? []) as unknown as Row[]) {
    const c = (counts[String(r.target_id)] ??= { client: 0, internal: 0 })
    if (r.visibility === 'internal') c.internal++
    else c.client++
    if (withLast)
      c.last = {
        body: String(r.body ?? ''),
        tag: r.tag ?? null,
        author_name: r.author_name ?? null,
        created_at: String(r.created_at ?? ''),
      }
  }
  return NextResponse.json({ counts, can_internal: g.internal })
}

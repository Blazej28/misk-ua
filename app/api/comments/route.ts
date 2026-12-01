import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isCommentTarget, type CommentVisibility } from '@/lib/comments/core'
import { commentAccessForRow, commentUrl, notifyComment } from '@/lib/comments/server'

export const dynamic = 'force-dynamic'

/** GET /api/comments?type=ksef|sale|document&id=… – komentarze faktury/dokumentu (wewnętrzne tylko dla biura). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const type = sp.get('type')
  const id = sp.get('id')
  if (!isCommentTarget(type) || !id) return NextResponse.json({ error: 'Zły adres' }, { status: 400 })
  const g = await commentAccessForRow(type, id)
  if (g.error) return g.error
  let q = createServiceRoleClient()
    .from('record_comments')
    .select('id, visibility, body, author_id, author_name, created_at')
    .eq('target_type', type)
    .eq('target_id', id)
    .is('deleted_at', null)
    .order('created_at')
  if (!g.internal) q = q.eq('visibility', 'client')
  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const me = g.access.user.id
  return NextResponse.json({
    comments: (data ?? []).map(c => ({ ...c, mine: c.author_id === me })),
    can_internal: g.internal,
  })
}

/** POST /api/comments – body: { type, id, visibility: 'client'|'internal', body } */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as { type?: string; id?: string; visibility?: string; body?: string }
  if (!isCommentTarget(b.type) || !b.id) return NextResponse.json({ error: 'Zły adres' }, { status: 400 })
  const text = String(b.body ?? '').trim()
  if (!text) return NextResponse.json({ error: 'Wpisz treść komentarza' }, { status: 400 })
  const visibility: CommentVisibility = b.visibility === 'internal' ? 'internal' : 'client'
  const g = await commentAccessForRow(b.type, b.id)
  if (g.error) return g.error
  if (visibility === 'internal' && !g.internal) return NextResponse.json({ error: 'Komentarze wewnętrzne dodaje tylko biuro rachunkowe' }, { status: 403 })
  const user = g.access.user
  const { data, error } = await createServiceRoleClient()
    .from('record_comments')
    .insert({
      company_id: g.companyId,
      target_type: b.type,
      target_id: b.id,
      visibility,
      body: text.slice(0, 4000),
      author_id: user.id,
      author_name: user.name || user.email,
    })
    .select('id, visibility, body, author_id, author_name, created_at')
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const type = b.type
  const id = b.id
  after(() =>
    notifyComment({
      companyId: g.companyId,
      target: type,
      targetId: id,
      visibility,
      authorId: user.id,
      authorName: user.name || user.email,
      authorInternal: g.internal,
      body: text,
      url: commentUrl(type, id),
    }).catch(e => console.error('[comments] notify:', (e as Error).message)),
  )
  return NextResponse.json({ comment: { ...data, mine: true } })
}

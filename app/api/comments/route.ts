import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isCommentTag, isCommentTarget, type CommentVisibility } from '@/lib/comments/core'
import {
  COMMENT_COLUMNS,
  COMMENT_COLUMNS_OLD,
  commentAccessForRow,
  commentLink,
  notifyComment,
} from '@/lib/comments/server'
import { BANK_TX_TAG_VALUES, bankTxTagLabel } from '@/lib/comments/tags'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/comments?type=ksef|sale|document|bank_tx&id=… – komentarze faktury/dokumentu/operacji bankowej (wewnętrzne tylko dla biura). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const type = sp.get('type')
  const id = sp.get('id')
  if (!isCommentTarget(type) || !id) return NextResponse.json({ error: 'Zły adres' }, { status: 400 })
  const g = await commentAccessForRow(type, id)
  if (g.error) return g.error
  const read = (cols: string) => {
    let q = createServiceRoleClient()
      .from('record_comments')
      .select(cols)
      .eq('target_type', type)
      .eq('target_id', id)
      .is('deleted_at', null)
      .order('created_at')
    if (!g.internal) q = q.eq('visibility', 'client')
    return q
  }
  let { data, error } = await read(COMMENT_COLUMNS)
  if (error) ({ data, error } = await read(COMMENT_COLUMNS_OLD))
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  const me = g.access.user.id
  return NextResponse.json({
    comments: ((data ?? []) as unknown as { author_id: string | null }[]).map(c => ({
      tag: null,
      ...c,
      mine: c.author_id === me,
    })),
    can_internal: g.internal,
  })
}

/** POST /api/comments – body: { type, id, visibility: 'client'|'internal', body, tag? } (tag = typ opisu operacji bankowej) */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as {
    type?: string
    id?: string
    visibility?: string
    body?: string
    tag?: string
  }
  if (!isCommentTarget(b.type) || !b.id) return NextResponse.json({ error: 'Zły adres' }, { status: 400 })
  const tag = b.type === 'bank_tx' && isCommentTag(b.tag, BANK_TX_TAG_VALUES) ? b.tag : null
  // Sam typ bez opisu też wystarczy (np. „Zwrot”) – wtedy treścią jest nazwa typu
  const text = String(b.body ?? '').trim() || (tag ? (bankTxTagLabel(tag) ?? '') : '')
  if (!text) return NextResponse.json({ error: 'Wpisz treść komentarza' }, { status: 400 })
  const visibility: CommentVisibility = b.visibility === 'internal' ? 'internal' : 'client'
  const g = await commentAccessForRow(b.type, b.id, true)
  if (g.error) return g.error
  if (visibility === 'internal' && !g.internal)
    return NextResponse.json({ error: 'Komentarze wewnętrzne dodaje tylko biuro rachunkowe' }, { status: 403 })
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
      ...(tag ? { tag } : {}),
    })
    .select(tag ? COMMENT_COLUMNS : COMMENT_COLUMNS_OLD)
    .single()
  if (error) {
    const missing = /tag|check constraint/i.test(error.message)
    return NextResponse.json(
      {
        error: missing
          ? 'Opisy operacji bankowych wymagają aktualizacji bazy danych (migracja „opisy operacji bankowych”)'
          : safeErrorText(error.message),
      },
      { status: safeErrorStatus(error.message) },
    )
  }
  const type = b.type
  const id = b.id
  after(async () =>
    notifyComment({
      companyId: g.companyId,
      target: type,
      targetId: id,
      visibility,
      authorId: user.id,
      authorName: user.name || user.email,
      authorInternal: g.internal,
      body: text,
      url: await commentLink(type, id),
    }).catch(e => console.error('[comments] notify:', (e as Error).message)),
  )
  return NextResponse.json({ comment: { tag: null, ...(data as object), mine: true } })
}

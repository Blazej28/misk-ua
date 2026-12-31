import { NextRequest, NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { missingTable, stampAccess } from '@/lib/stamps/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/stamps/history?companyId=… → ostatnie podpisy pieczątką (Właściciel/Administrator: wszystkie, inni: własne). */
export async function GET(request: NextRequest) {
  const g = await stampAccess(request.nextUrl.searchParams.get('companyId'))
  if (g.error) return g.error
  const { db, user, companyId, canManage } = g.access
  let q = db
    .from('company_stamp_uses')
    .select('id, created_at, user_id, stamp_ids, source_kind, source_name, result_kind, result_id, file_name')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(50)
  if (!canManage) q = q.eq('user_id', user.id)
  const { data, error } = await q
  if (error)
    return missingTable(error)
      ? NextResponse.json({ uses: [] })
      : jsonError(safeErrorStatus(error.message), safeErrorText(error.message))
  const ids = [...new Set((data ?? []).flatMap(r => (r.stamp_ids as string[]) ?? []))]
  const { data: st } = ids.length ? await db.from('company_stamps').select('id, label').in('id', ids) : { data: [] }
  const label = new Map((st ?? []).map(s => [s.id as string, s.label as string]))
  // company_stamp_uses.user_id nie ma klucza obcego do users, więc nazwiska osobnym zapytaniem
  const userIds = [...new Set((data ?? []).map(r => r.user_id as string).filter(Boolean))]
  const { data: us } = userIds.length
    ? await db.from('users').select('id, name, email').in('id', userIds)
    : { data: [] }
  const who = new Map((us ?? []).map(u => [u.id as string, (u.name || u.email) as string]))
  const uses = (data ?? []).map(r => {
    return {
      id: r.id,
      created_at: r.created_at,
      who: who.get(r.user_id as string) || '—',
      stamps: ((r.stamp_ids as string[]) ?? []).map(id => label.get(id) ?? '—'),
      source_kind: r.source_kind,
      source_name: r.source_name,
      result_kind: r.result_kind,
      result_id: r.result_id,
      file_name: r.file_name,
    }
  })
  return NextResponse.json({ uses }, { headers: { 'Cache-Control': 'no-store' } })
}

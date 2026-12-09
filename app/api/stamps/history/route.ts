import { NextRequest, NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { missingTable, stampAccess } from '@/lib/stamps/server'

export const dynamic = 'force-dynamic'

/** GET /api/stamps/history?companyId=… → ostatnie podpisy pieczątką (Właściciel/Administrator: wszystkie, inni: własne). */
export async function GET(request: NextRequest) {
  const g = await stampAccess(request.nextUrl.searchParams.get('companyId'))
  if (g.error) return g.error
  const { db, user, companyId, canManage } = g.access
  let q = db
    .from('company_stamp_uses')
    .select('id, created_at, user_id, stamp_ids, source_kind, source_name, result_kind, result_id, file_name, users:user_id (name, email)')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(50)
  if (!canManage) q = q.eq('user_id', user.id)
  const { data, error } = await q
  if (error) return missingTable(error) ? NextResponse.json({ uses: [] }) : jsonError(500, error.message)
  const ids = [...new Set((data ?? []).flatMap(r => (r.stamp_ids as string[]) ?? []))]
  const { data: st } = ids.length ? await db.from('company_stamps').select('id, label').in('id', ids) : { data: [] }
  const label = new Map((st ?? []).map(s => [s.id as string, s.label as string]))
  const uses = (data ?? []).map(r => {
    const u = r.users as unknown as { name: string | null; email: string | null } | null
    return {
      id: r.id,
      created_at: r.created_at,
      who: u?.name || u?.email || '—',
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

import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { doubtsOf, NOTICE_COLS, runNoticeMatching, type NoticeRow } from '@/lib/purchases/notices'

import { NOTICE_TEXTS } from '@/lib/purchases/notice-texts'
import { rowsIn } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'no-store' }

/**
 * GET /api/purchases/notices?companyId=…  – zapowiedzi zakupów czekające na fakturę i do potwierdzenia (uprawnienie „Faktury”)
 * GET /api/purchases/notices?invoiceId=… – zapowiedź połączona z fakturą (karta faktury)
 */
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams
  const db = createServiceRoleClient()
  const invoiceId = sp.get('invoiceId')
  if (invoiceId) {
    const { data: inv } = await db
      .from('ksef_imported_invoices')
      .select('id, company_id, seller_name, gross_amount, currency, issue_date')
      .eq('id', invoiceId)
      .maybeSingle()
    if (!inv) return NextResponse.json({ notice: null }, { headers: NO_STORE })
    const g = await requireCompanyAccess(inv.company_id, { view: 'documents' }) // A-L10
    if (g.error) return g.error
    const { data, error } = await db
      .from('purchase_notices')
      .select(NOTICE_COLS)
      .eq('invoice_id', invoiceId)
      .in('status', ['suggested', 'matched'])
      .order('updated_at', { ascending: false })
      .limit(1)
    if (error || !data?.length) return NextResponse.json({ notice: null }, { headers: NO_STORE })
    const n = data[0] as NoticeRow
    const names = await projectNames(db, [n])
    return NextResponse.json(
      {
        notice: decorate(n, names),
        doubts: n.status === 'suggested' ? doubtsOf(n, inv) : [],
        can_edit: g.access.isSuperAdmin || g.access.permissions.includes('invoices'),
      },
      { headers: NO_STORE },
    )
  }
  const companyId = sp.get('companyId')
  const g = await requireCompanyAccess(companyId, { permission: 'invoices' })
  if (g.error) return g.error
  const { data, error } = await db
    .from('purchase_notices')
    .select(NOTICE_COLS)
    .eq('company_id', companyId!)
    .in('status', ['pending', 'suggested'])
    .order('purchase_date', { ascending: false })
    .limit(200)
  if (error) return NextResponse.json({ notices: [] }, { headers: NO_STORE }) // baza bez migracji
  const rows = (data ?? []) as NoticeRow[]
  const names = await projectNames(db, rows)
  return NextResponse.json({ notices: rows.map(n => decorate(n, names)) }, { headers: NO_STORE })
}

/** POST { companyId, action: 'rematch' } – „Szukaj faktur teraz” */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; action?: string }
  const g = await requireCompanyAccess(body.companyId, { permission: 'invoices', write: true })
  if (g.error) return g.error
  if (body.action !== 'rematch') return NextResponse.json({ error: NOTICE_TEXTS.errors.unknown }, { status: 400 })
  const r = await runNoticeMatching(body.companyId!)
  return NextResponse.json({ matched: r.results.length, results: r.results })
}

async function projectNames(db: ReturnType<typeof createServiceRoleClient>, rows: NoticeRow[]) {
  const ids = [
    ...new Set(rows.flatMap(n => [n.project_id, ...(n.splits ?? []).map(s => s.project_id)]).filter(Boolean)),
  ] as string[]
  if (!ids.length) return new Map<string, string>()
  const { data } = await rowsIn(ids, part => db.from('projects').select('id, name').in('id', part))
  return new Map((data ?? []).map(p => [p.id as string, p.name as string]))
}

function decorate(n: NoticeRow, names: Map<string, string>) {
  return {
    id: n.id,
    user_name: n.user_name,
    channel: n.channel,
    transcript: n.transcript,
    seller: n.seller,
    gross_amount: n.gross_amount,
    currency: n.currency,
    purchase_date: n.purchase_date,
    project_id: n.project_id,
    project_name: n.project_id ? (names.get(n.project_id) ?? null) : null,
    project_text: n.project_text,
    splits: (n.splits ?? []).map(s => ({
      ...s,
      project_name: s.project_id ? (names.get(s.project_id) ?? null) : null,
    })),
    status: n.status,
    invoice_id: n.invoice_id,
    matched_auto: n.matched_auto,
    split_applied: !!n.applied?.split,
    created_at: n.created_at,
  }
}

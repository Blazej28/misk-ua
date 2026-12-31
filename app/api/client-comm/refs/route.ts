import { NextRequest, NextResponse } from 'next/server'
import { isContractorKey } from '@/lib/client-comm/core'
import { commGuard } from '@/lib/client-comm/guard'
import { db } from '@/lib/client-comm/server'
import { CC_T } from '@/lib/client-comm/texts'

export const dynamic = 'force-dynamic'

/** GET – do czego przypiąć wiadomość: faktury tego klienta i projekty firmy (zlecenie i pojazd wpisuje się ręcznie). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const g = await commGuard(sp.get('company_id'), 'view')
  if (g.error) return g.error
  const key = sp.get('key')
  if (!isContractorKey(key)) return NextResponse.json({ error: CC_T.err.badKey }, { status: 400 })
  const d = db()
  const [kind, ...rest] = key.split(':')
  const val = rest.join(':')
  let inv = d
    .from('sales_invoices')
    .select('id, number, issue_date, gross_total, currency, due_date, payment_status, status')
    .eq('company_id', g.companyId)
    .neq('status', 'cancelled')
    .order('issue_date', { ascending: false })
    .limit(50)
  if (kind === 'nip') inv = inv.eq('buyer_nip', val)
  else if (kind === 'tax') inv = inv.eq('buyer_tax_id', val)
  else if (kind === 'name') inv = inv.ilike('buyer_name', val.replace(/[%_]/g, ''))
  else inv = inv.eq('id', '00000000-0000-0000-0000-000000000000')
  const [invoices, projects] = await Promise.all([
    inv,
    d
      .from('projects')
      .select('id, name')
      .eq('company_id', g.companyId)
      .order('created_at', { ascending: false })
      .limit(50),
  ])
  return NextResponse.json(
    { invoices: invoices.data ?? [], projects: projects.data ?? [] },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

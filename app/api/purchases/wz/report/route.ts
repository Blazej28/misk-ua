import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { monthRange } from '@/lib/purchases/wz-core'
import { linkAndApplyQuietly } from '@/lib/purchases/wz-server'
import { WZ_T } from '@/lib/purchases/wz-texts'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/purchases/wz/report?companyId=…&month=RRRR-MM
 * Raport na koniec miesiąca: pozycje bez projektu
 * - z WZ od dostawców (data WZ w miesiącu),
 * - z faktur zakupowych (data wystawienia w miesiącu): cała faktura bez projektu albo pozycje podziału bez projektu.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const g = await requireCompanyAccess(companyId, { module: 'wz_received', view: 'invoices' })
  if (g.error) return g.error
  const range = monthRange(sp.get('month') ?? '')
  if (!range) return NextResponse.json({ error: WZ_T.errMonth }, { status: 400 })
  await linkAndApplyQuietly(companyId!)
  const supabase = createServiceRoleClient()

  const { data: notes, error } = await supabase
    .from('received_delivery_notes')
    .select(
      'id, number, issue_date, supplier_name, invoice_id, lines:received_delivery_note_lines(line_no, name, quantity, unit, project_id)',
    )
    .eq('company_id', companyId!)
    .gte('issue_date', range.from)
    .lt('issue_date', range.to)
    .order('issue_date')
  if (error)
    return NextResponse.json(
      {
        error: /received_delivery_notes/.test(safeErrorText(error.message))
          ? WZ_T.errNoMigration
          : safeErrorText(error.message),
      },
      { status: safeErrorStatus(error.message) },
    )
  const wzLines = (notes ?? []).flatMap(n => {
    const lines = (
      (n.lines ?? []) as {
        line_no: number
        name: string
        quantity: number | null
        unit: string | null
        project_id: string | null
      }[]
    ).sort((a, b) => a.line_no - b.line_no)
    const base = {
      note_id: n.id,
      number: n.number,
      issue_date: n.issue_date,
      supplier_name: n.supplier_name,
      has_invoice: !!n.invoice_id,
    }
    if (!lines.length)
      return [
        {
          ...base,
          line_no: null as number | null,
          name: WZ_T.noLines,
          quantity: null as number | null,
          unit: null as string | null,
        },
      ]
    return lines
      .filter(l => !l.project_id)
      .map(l => ({ ...base, line_no: l.line_no as number | null, name: l.name, quantity: l.quantity, unit: l.unit }))
  })

  const { data: invoices } = await allRows(
    supabase
      .from('ksef_imported_invoices')
      .select('id, invoice_number, issue_date, seller_name, net_amount, gross_amount, currency, project_id, cost_split')
      .eq('company_id', companyId!)
      .eq('subject_type', 'Subject2')
      .gte('issue_date', range.from)
      .lt('issue_date', range.to)
      .order('issue_date'),
  )
  const all = invoices ?? []
  const splitIds = all.filter(i => i.cost_split).map(i => i.id as string)
  const ids = all.map(i => i.id as string)
  const [{ data: allocs }, { data: linked }] = await Promise.all([
    splitIds.length
      ? rowsIn(splitIds, part =>
          supabase
            .from('invoice_line_allocations')
            .select('invoice_id, line_no, name, net_amount, gross_amount')
            .in('invoice_id', part)
            .is('project_id', null)
            .order('line_no'),
        )
      : Promise.resolve({
          data: [] as { invoice_id: string; line_no: number; name: string; net_amount: number; gross_amount: number }[],
        }),
    ids.length
      ? rowsIn(ids, part => supabase.from('received_delivery_notes').select('invoice_id').in('invoice_id', part))
      : Promise.resolve({ data: [] as { invoice_id: string }[] }),
  ])
  const withWz = new Set((linked ?? []).map(l => l.invoice_id as string))
  const byId = new Map(all.map(i => [i.id as string, i]))
  const invoiceLines = [
    ...all
      .filter(i => !i.cost_split && !i.project_id)
      .map(i => ({
        invoice_id: i.id,
        invoice_number: i.invoice_number,
        issue_date: i.issue_date,
        seller_name: i.seller_name,
        currency: i.currency,
        line_no: null as number | null,
        name: WZ_T.wholeInvoice,
        net: Number(i.net_amount) || 0,
        gross: Number(i.gross_amount) || 0,
        from_wz: withWz.has(i.id as string),
      })),
    ...(allocs ?? []).map(a => {
      const i = byId.get(a.invoice_id as string)!
      return {
        invoice_id: i.id,
        invoice_number: i.invoice_number,
        issue_date: i.issue_date,
        seller_name: i.seller_name,
        currency: i.currency,
        line_no: a.line_no as number,
        name: a.name as string,
        net: Number(a.net_amount) || 0,
        gross: Number(a.gross_amount) || 0,
        from_wz: withWz.has(i.id as string),
      }
    }),
  ].sort(
    (a, b) =>
      String(a.issue_date).localeCompare(String(b.issue_date)) ||
      String(a.invoice_number).localeCompare(String(b.invoice_number)) ||
      (a.line_no ?? 0) - (b.line_no ?? 0),
  )

  return NextResponse.json(
    { month: sp.get('month'), wzLines, invoiceLines, wzNotesCount: notes?.length ?? 0, invoicesCount: all.length },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

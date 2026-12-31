import { safeErrorText } from '@/lib/security/safe-error'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { officeCompanies } from '@/lib/office/server'
import { officeContext } from '@/lib/office/time-server'
import { groupOfficeInvoices, type OfficeInvoiceRow } from '@/lib/office/office-invoicing'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
const err = (status: number, error: string) =>
  NextResponse.json({ error: safeErrorText(error) }, { status, headers: NO_STORE })

/**
 * GET /api/office/invoicing?office=<firma biura> — Panel biura → „Fakturowanie biura”:
 * faktury wystawione przez firmę biura każdemu klientowi (po NIP nabywcy) i faktury cykliczne za obsługę
 * (recurring_invoices: wystawca = firma biura, nabywca = firma klienta), osobno dla każdego klienta.
 * Wymaga roli Właściciela / Administratora w firmie biura.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const requested = request.nextUrl.searchParams.get('office')
  if (!requested) return err(400, 'Виберіть компанію бюро')
  const [all, ctx] = await Promise.all([
    officeCompanies(u.scope).catch(() => []),
    officeContext(u.user, u.scope, requested),
  ])
  if (ctx.office !== requested) return err(403, 'Рахунки бюро виставляє Власник або Адміністратор компанії бюро')
  const office = ctx.office
  const clients = all.filter(c => c.id !== office)
  const ids = clients.length ? clients.map(c => c.id) : ['__none__']
  const supabase = createServiceRoleClient()
  const yearStart = `${new Date().getFullYear()}-01-01`
  const [schedules, invoices] = await Promise.all([
    allRows(
      supabase
        .from('recurring_invoices')
        .select('id, buyer_company_id, name, frequency, next_run, active, auto_issue, generated_count')
        .eq('company_id', office)
        .in('buyer_company_id', ids),
    ),
    allRows(
      supabase
        .from('sales_invoices')
        .select(
          'id, number, status, issue_date, due_date, buyer_nip, buyer_name, gross_total, corrections_total, paid_amount, payment_status, currency',
        )
        .eq('company_id', office)
        .gte('issue_date', `${Number(yearStart.slice(0, 4)) - 1}-01-01`)
        .order('issue_date', { ascending: false }),
    ),
  ])
  if (schedules.error) return err(500, schedules.error.message)
  if (invoices.error) return err(500, invoices.error.message)
  const rows = groupOfficeInvoices(
    clients.map(c => ({ id: c.id, name: c.name, nip: c.nip })),
    (invoices.data ?? []) as OfficeInvoiceRow[],
    (schedules.data ?? []) as {
      id: string
      buyer_company_id: string
      name: string | null
      frequency: string
      next_run: string | null
      active: boolean
      auto_issue: boolean
      generated_count: number | null
    }[],
    yearStart,
  )
  return NextResponse.json({ office, clients: rows }, { headers: NO_STORE })
}

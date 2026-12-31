import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canSeeBankBalance, guardCompany } from '@/lib/invoicing/api-guard'
import { cashGap, GAP_DAYS, type GapBalance, type GapItem } from '@/lib/client/cash-gap'
import { loadMoney } from '@/lib/client/money-server'
import { allRows } from '@/lib/supabase/fetch-all'
import { canView } from '@/lib/team'
import { withEffectiveDue } from '@/lib/tax/due-dates'
import { todayPl } from '@/lib/czuwanie/server'
import { round2 } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const num = (v: unknown) => Number(v) || 0
const dayAfter = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

/**
 * GET /api/client/cash-gap?company_id=…
 * „Dziś” firmy: czy saldo rachunków wystarczy na płatności z 7 i 30 dni (lib/client/cash-gap.ts).
 * Widzi to tylko osoba, która widzi saldo; liczymy płatności z obszarów, do których ma dostęp.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'bank')
  if (g.error) return g.error
  if (!(await canSeeBankBalance(companyId))) return NextResponse.json({ hidden: true })
  const role = g.access.isSuperAdmin ? 'company_owner' : g.access.role
  const sees = (area: 'documents' | 'finance') => canView(role, g.access.permissions, area)

  const db = createServiceRoleClient()
  const today = todayPl()
  const until = dayAfter(today, GAP_DAYS[1])
  const none = Promise.resolve({ data: [], error: null })
  const [money, purchases, taxes, salaries] = await Promise.all([
    loadMoney(db, companyId!, g.access),
    sees('documents')
      ? allRows(
          db
            .from('ksef_imported_invoices')
            .select('id, due_date, gross_amount, gross_pln, paid_amount')
            .eq('company_id', companyId!)
            .eq('subject_type', 'Subject2')
            .neq('payment_status', 'paid')
            .not('review_status', 'in', '(hidden,rejected)')
            .is('private_status', null)
            .gt('gross_amount', 0)
            .lte('due_date', until),
        )
      : none,
    sees('finance')
      ? allRows(
          db
            .from('tax_obligations')
            .select('id, month, tax_type, amount, paid_amount, due_date, client_paid_at')
            .eq('company_id', companyId!)
            .not('sent_at', 'is', null)
            .neq('status', 'paid')
            .gt('amount', 0),
        )
      : none,
    sees('finance')
      ? allRows(
          db
            .from('payroll_lists')
            .select('id, payment_date, total_net')
            .eq('company_id', companyId!)
            .not('status', 'in', '(paid,archived)')
            .gte('payment_date', today)
            .lte('payment_date', until),
        )
      : none,
  ])
  const failed = money.error ?? purchases.error ?? taxes.error ?? salaries.error
  if (failed || !money.data) {
    console.error('[client/cash-gap]', failed?.message)
    return NextResponse.json({ error: 'Nie udało się sprawdzić płatności' }, { status: 503 })
  }

  // Tylko rachunki w złotych; z rachunku VAT nie zapłaci się faktur ani wypłat
  const accounts = money.data.accounts.filter(a => a.currency === 'UAH' && !a.vat)
  const counted = accounts.filter(a => a.amount !== null)
  const balance: GapBalance = {
    amount: counted.length ? round2(counted.reduce((s, a) => s + num(a.amount), 0)) : null,
    at: counted.map(a => a.at ?? '').sort()[0] || null,
    missing: accounts.length - counted.length,
  }
  const items: GapItem[] = [
    ...(purchases.data ?? []).map(r => {
      const gross = num(r.gross_amount)
      const rate = r.gross_pln == null ? 1 : num(r.gross_pln) / gross
      return {
        kind: 'purchase' as const,
        due: r.due_date as string | null,
        amount: round2((gross - num(r.paid_amount)) * rate),
      }
    }),
    ...withEffectiveDue(taxes.data ?? [])
      .filter(r => !r.client_paid_at)
      .map(r => ({
        kind: 'tax' as const,
        due: r.due_date as string | null,
        amount: round2(num(r.amount) - num(r.paid_amount)),
      })),
    ...(salaries.data ?? []).map(r => ({
      kind: 'salary' as const,
      due: r.payment_date as string | null,
      amount: num(r.total_net),
    })),
  ]
  return NextResponse.json({ hidden: false, today, ...cashGap(balance, items, today) })
}

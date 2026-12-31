import { NextResponse } from 'next/server'
import { jsonError, requireAccountantPanel } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { officeCompanies, officeStaff } from '@/lib/office/server'
import { foreignPeople, officeRows, officeView } from '@/lib/office/office-rows'
import { dueWindowEnd } from '@/lib/tax/deadlines'
import { addDays, type ObligationRow } from '@/lib/moj-dzien/core'
import { todayPl } from '@/lib/czuwanie/server'
import { isOfficeAdminRole, teamLoad } from '@/lib/office/team-core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { withEffectiveDue } from '@/lib/tax/due-dates'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

/**
 * GET /api/office/zespol – Zarządzanie biurem → „Zespół i obciążenie”: liczby na osobę z biura
 * (klienci jako opiekun, podatki do wysłania i niezapłacone, zadania, druga para oczu). Tylko administrator biura.
 */
export async function GET() {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  if (!isOfficeAdminRole(u.user.role)) return jsonError(403, 'Tylko dla administratora biura')
  try {
    const db = createServiceRoleClient()
    const today = todayPl()
    const companies = await officeCompanies(u.scope)
    const ids = companies.map(c => c.id)
    const inIds = ids.length ? ids : ['__none__']
    const [staff, owners, obl, tasks, reviews] = await Promise.all([
      officeStaff(ids),
      rowsIn(
        inIds,
        part =>
          db
            .from('office_client_settings')
            .select('company_id, accountant_user_id, office_key, updated_by, updated_at')
            .in('company_id', part),
        { key: ['company_id', 'office_key'] },
      ),
      allRows(
        db
          .from('tax_obligations')
          .select('company_id, tax_type, amount, paid_amount, due_date, status, sent_at, client_paid_at, month')
          .in('company_id', inIds)
          .neq('status', 'paid')
          .lte('due_date', dueWindowEnd(today)),
      ),
      allRows(
        db
          .from('office_tasks')
          .select('assignee_id, due_date, company_id, created_by')
          .is('done_at', null)
          .in('company_id', inIds),
      ),
      allRows(
        db
          .from('doc_reviews')
          .select('reviewer_id, requested_by, status')
          .in('company_id', inIds)
          .in('status', ['requested', 'changes'])
          .gte('created_at', `${addDays(today, -90)}T00:00:00Z`),
      ),
    ])
    if (owners.error ?? tasks.error) throw new Error((owners.error ?? tasks.error)!.message)
    // Klient dwóch biur: opiekunowie i zadania tylko tego biura
    const view = await officeView(u.user.id, ids, { all: u.scope === null })
    const [myOwners, foreign] = await Promise.all([
      officeRows(view, owners.data, r => String(r.company_id)),
      foreignPeople(
        view,
        (tasks.data ?? []).map(t => t.created_by as string),
      ),
    ])
    const rows = teamLoad({
      staff,
      companyIds: ids,
      owners: myOwners as { company_id: string; accountant_user_id: string | null }[],
      obligations: withEffectiveDue(obl.data as ObligationRow[] | null).map(o => ({
        ...o,
        amount: Number(o.amount),
        paid_amount: Number(o.paid_amount || 0),
      })),
      tasks: (tasks.data ?? []).filter(t => t.assignee_id === u.user.id || !foreign.has(t.created_by as string)) as {
        assignee_id: string | null
        due_date: string | null
      }[],
      reviews: (reviews.data ?? []) as { reviewer_id: string; requested_by: string; status: string }[],
      today,
    })
    return NextResponse.json({ today, rows }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}

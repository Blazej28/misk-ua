import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canAccessCompany, requireCompanyAccess } from '@/lib/auth/company-access'
import { canView } from '@/lib/team'
import { checkSupplierAccount, loadPaidAccounts } from '@/lib/bank/account-change'
import { settlePurchaseCorrections } from '@/lib/bank/corrections'
import { byDueDate, isToPay, transferFor } from '@/lib/invoicing/to-pay-core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayPl } from '@/lib/czuwanie/server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/client/to-pay?company_id=…
 * Zakładka „Do zapłacenia”: faktury zakupu zlecone do zapłaty (pay_requested_at), jeszcze niezapłacone, od najbliższego
 * terminu, z treścią kodu QR przelewu. Odhaczenie i zlecenie idą przez PATCH /api/ksef/inbox/[id].
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'accounting' })
  if (g.error) return g.error
  const role = g.access.isSuperAdmin ? 'company_owner' : g.access.role
  if (!canView(role, g.access.permissions, 'documents'))
    return NextResponse.json({ error: 'Brak dostępu do faktur kosztowych' }, { status: 403 })

  // Korekty od dostawców zmniejszają kwotę do zapłaty (jak w /api/client/purchases-due)
  await settlePurchaseCorrections(companyId!).catch(() => 0)
  const sb = createServiceRoleClient()
  const { data, error } = await allRows(
    sb
      .from('ksef_imported_invoices')
      .select(
        'id, company_id, ksef_number, origin, document_id, invoice_number, seller_name, seller_nip, issue_date, due_date, currency, gross_amount, vat_amount, paid_amount, payment_status, review_status, approval_status, not_mine_at, private_status, pay_requested_by_name, pay_request_note, xml_content',
      )
      .eq('company_id', companyId!)
      .eq('subject_type', 'Subject2')
      .not('pay_requested_at', 'is', null)
      .neq('payment_status', 'paid')
      .gt('gross_amount', 0),
  )
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })

  const rows = (data ?? []).filter(isToPay)
  const docIds = [...new Set(rows.map(r => r.document_id as string | null).filter((d): d is string => !!d))]
  const nips = [...new Set(rows.map(r => r.seller_nip as string | null).filter((n): n is string => !!n))]
  const [docs, paidBefore, canEdit] = await Promise.all([
    docIds.length
      ? allRows(
          sb
            .from('documents')
            .select('id, file_url, mime_type, file_name')
            .eq('company_id', companyId!)
            .in('id', docIds),
        )
      : Promise.resolve({ data: [] }),
    loadPaidAccounts(sb, companyId!, nips),
    canAccessCompany(g.access.user, companyId!, { permission: 'documents', write: true }),
  ])
  const docOf = new Map((docs.data ?? []).map(d => [d.id as string, d]))
  const today = todayPl()

  const invoices = rows
    .map(({ xml_content, document_id, review_status, approval_status, not_mine_at: _n, private_status: _p, ...r }) => {
      const t = transferFor({ ...r, xml_content })
      const doc = document_id ? docOf.get(document_id as string) : undefined
      const acc = checkSupplierAccount(t.account, paidBefore?.[r.seller_nip as string] ?? [])
      return {
        ...r,
        due_date: (r.due_date as string | null) ?? null,
        issue_date: (r.issue_date as string | null) ?? null,
        ...t,
        overdue: !!r.due_date && (r.due_date as string) < today,
        newAccount: acc.status === 'new' ? acc.previous : null,
        accountUnchecked: !paidBefore && !!t.account && !!r.seller_nip,
        waiting: approval_status === 'pending' ? 'approval' : review_status === 'to_clarify' ? 'clarify' : null,
        photo: doc?.file_url ? { name: doc.file_name ?? '', mime: doc.mime_type ?? '', fileUrl: doc.file_url } : null,
      }
    })
    .filter(r => r.remaining > 0.005)
    .sort(byDueDate)

  return NextResponse.json({ invoices, today, canEdit })
}

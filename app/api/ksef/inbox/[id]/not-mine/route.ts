import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse, after } from 'next/server'
import { canAccessCompany, requireUser } from '@/lib/auth/company-access'
import { isCompanyAccountant } from '@/lib/braki/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { ACCOUNTANT_ROLES, companyUsers } from '@/lib/documents/flow-server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isNotMineReason } from '@/lib/ksef/not-mine-core'
import {
  canConfirmNotMine,
  confirmNotMine,
  confirmOwnPurchase,
  markNotMineStep,
  reportNotMine,
  withdrawNotMine,
} from '@/lib/ksef/not-mine-server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

async function load(id: string) {
  const { data } = await createServiceRoleClient().from('ksef_imported_invoices').select('*').eq('id', id).maybeSingle()
  return data as Record<string, unknown> | null
}

/** GET – kto może potwierdzić zgłoszenie i dane firmy do pisma do sprzedawcy. */
export async function GET(_request: NextRequest, { params }: Ctx) {
  const u = await requireUser()
  if (u.error) return u.error
  const inv = await load((await params).id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const companyId = String(inv.company_id)
  if (!(await canAccessCompany(u.user, companyId, { view: 'accounting' }))) return apiError(403, 'forbidden')
  const [accountant, accountants, { data: company }] = await Promise.all([
    canConfirmNotMine(u.user, companyId),
    companyUsers(companyId, ACCOUNTANT_ROLES),
    createServiceRoleClient().from('companies').select('name, nip').eq('id', companyId).maybeSingle(),
  ])
  return NextResponse.json({
    can_confirm: accountant,
    has_accountant: accountants.length > 0,
    company: { name: (company?.name as string) ?? '', nip: (company?.nip as string | null) ?? null },
  })
}

/**
 * POST /api/ksef/inbox/[id]/not-mine – „To nie moja faktura” (faktura zakupowa z KSeF, która nie dotyczy firmy).
 *   { action: 'report', reason, note }  zgłoszenie: faktura wypada z kosztów, VAT i płatności, księgowa dostaje powiadomienie
 *   { action: 'confirm' }               potwierdzenie księgowej
 *   { action: 'withdraw' }              „To jednak nasza faktura”
 *   { action: 'step', step, done }      odhaczenie: napisano do sprzedawcy / zgłoszono nadużycie w KSeF
 *   { action: 'ours' }                  „Tak, to zakup firmy” (pytanie o płatność spoza konta firmy)
 * Do KSeF nic nie jest wysyłane: nabywca nie może tam odrzucić faktury, a zgłoszenia nadużycia nie ma w API.
 */
export async function POST(request: NextRequest, { params }: Ctx) {
  const u = await requireUser()
  if (u.error) return u.error
  const inv = await load((await params).id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const companyId = String(inv.company_id)
  if (!(await canAccessCompany(u.user, companyId, { permission: 'documents', write: true })))
    return apiError(403, 'forbidden')
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>

  let r: Awaited<ReturnType<typeof reportNotMine>>
  if (body.action === 'report') {
    if (!isNotMineReason(body.reason)) return NextResponse.json({ error: 'Wybierz powód' }, { status: 400 })
    r = await reportNotMine(u.user, inv, {
      reason: body.reason,
      note: String(body.note ?? '')
        .trim()
        .slice(0, 1000),
    })
  } else if (body.action === 'confirm') r = await confirmNotMine(u.user, inv)
  else if (body.action === 'withdraw') r = await withdrawNotMine(u.user, inv)
  else if (body.action === 'ours') r = await confirmOwnPurchase(inv)
  else if (body.action === 'step' && (body.step === 'seller' || body.step === 'ksef'))
    r = await markNotMineStep(inv, body.step, body.done !== false)
  else return NextResponse.json({ error: 'Nieznana czynność' }, { status: 400 })

  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  after(() => checkCompanyIfClosed(companyId))
  return NextResponse.json({ invoice: r.invoice, waiting: !!r.waiting })
}

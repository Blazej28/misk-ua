import { NextRequest, NextResponse } from 'next/server'
import { canAccessCompany } from '@/lib/auth/company-access'
import { apiError } from '@/lib/http/api-errors'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { monthOf, parseNumber } from '@/lib/it-projects/core'
import { applyInvoiceSplit, detachInvoice, loadInvoiceSplit, loadPurchase } from '@/lib/it-projects/invoice-split'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const UUID = /^[0-9a-f-]{36}$/i
const uuid = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null)

/** Zmiana podziału to zapis w Projektach i w Zakupach: potrzebne oba uprawnienia (jak przy „KILKA”). */
async function guardWrite(invoiceId: string | null) {
  const invoice = invoiceId ? await loadPurchase(invoiceId) : null
  if (!invoice) return { error: apiError(404, 'invoice_not_found') }
  const g = await guardCompany(invoice.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return { error: g.error }
  if (!(await canAccessCompany(g.user, invoice.company_id, { permission: 'documents', write: true })))
    return { error: apiError(403, 'forbidden') }
  return { invoice, userId: g.user.id }
}

/** GET ?company_id&service_id&month&invoice_id — faktury do wyboru i proponowany podział według kosztów usług z miesiąca. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  if (!(await canAccessCompany(g.user, companyId!, { permission: 'documents', write: true })))
    return apiError(403, 'forbidden')
  try {
    return NextResponse.json(
      await loadInvoiceSplit(companyId!, {
        serviceId: uuid(sp.get('service_id')),
        month: monthOf(sp.get('month')),
        invoiceId: uuid(sp.get('invoice_id')),
      }),
    )
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** POST { invoice_id, service_id, month, shares: [{ project_id, net }] } — podział faktury na projekty; reszta = koszt ogólny. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const g = await guardWrite(uuid(body.invoice_id))
  if (g.error) return g.error
  const month = monthOf(body.month)
  const serviceId = uuid(body.service_id)
  if (!month) return NextResponse.json({ error: 'Wybierz miesiąc' }, { status: 400 })
  if (!serviceId) return NextResponse.json({ error: 'Wybierz portal' }, { status: 400 })
  const shares = (Array.isArray(body.shares) ? body.shares.slice(0, 200) : []).map((s: Record<string, unknown>) => ({
    project_id: uuid(s?.project_id) ?? '',
    net: parseNumber(s?.net) ?? 0,
  }))
  if (shares.some(s => !s.project_id)) return apiError(400, 'project_not_found')
  try {
    const error = await applyInvoiceSplit(g.invoice, { serviceId, month, shares, userId: g.userId })
    return error ? NextResponse.json({ error }, { status: 400 }) : NextResponse.json({ ok: true })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** DELETE ?invoice_id — „Odłącz fakturę”: bez powiązania z usługami, faktura wraca do kosztu ogólnego. */
export async function DELETE(request: NextRequest) {
  const g = await guardWrite(uuid(request.nextUrl.searchParams.get('invoice_id')))
  if (g.error) return g.error
  try {
    await detachInvoice(g.invoice)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

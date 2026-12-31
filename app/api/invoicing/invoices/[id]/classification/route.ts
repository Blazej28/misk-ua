import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { classificationInput, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import {
  classificationFingerprint,
  classifyTransaction,
  isClassificationConfirmed,
} from '@/lib/invoicing/foreign-trade'
import {
  canConfirmClassification,
  requestClassificationConfirm,
  withSupplyKinds,
} from '@/lib/invoicing/classification-server'
import { FT_T, FT_UI } from '@/lib/invoicing/foreign-trade-country'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

async function current(id: string) {
  const inv = await loadInvoice(id)
  if (!inv) return null
  const { data: items } = await createServiceRoleClient().from('sales_invoice_items').select('*').eq('invoice_id', id)
  const input = {
    ...(inv as unknown as InvoiceInput),
    items: await withSupplyKinds((items ?? []) as InvoiceInput['items'], (inv as { company_id: string }).company_id),
  }
  return { inv, input }
}

/** GET — klasyfikacja transakcji szkicu: rodzaj, podpowiedź, powody potwierdzenia, czy potwierdzona i czy ja mogę potwierdzić. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const c = await current(id)
  if (!c) return NextResponse.json({ error: FT_UI.errNotFound }, { status: 404 })
  const g = await guardCompany(c.inv.company_id)
  if (g.error) return g.error
  const ci = classificationInput(c.input)
  return NextResponse.json({
    classification: classifyTransaction(ci),
    confirmed: isClassificationConfirmed({
      ...ci,
      classification_confirmed_at: c.inv.classification_confirmed_at as string | null,
      classification_fingerprint: c.inv.classification_fingerprint as string | null,
    }),
    confirmed_at: c.inv.classification_confirmed_at ?? null,
    requested_at: c.inv.classification_requested_at ?? null,
    can_confirm: await canConfirmClassification(c.inv.company_id),
  })
}

/** POST — body { action: 'confirm' | 'request' | 'revoke' }. Potwierdza tylko osoba z uprawnieniem „Podatki, rozliczenia i JPK”. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const c = await current(id)
  if (!c) return NextResponse.json({ error: FT_UI.errNotFound }, { status: 404 })
  const g = await guardCompany(c.inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  if (c.inv.status !== 'draft') return NextResponse.json({ error: FT_UI.errIssued }, { status: 409 })
  const body = (await request.json().catch(() => ({}))) as { action?: string }
  const supabase = createServiceRoleClient()
  if (body.action === 'request') {
    await requestClassificationConfirm(id, c.input, g.user.id)
    return NextResponse.json({ ok: true })
  }
  if (!(await canConfirmClassification(c.inv.company_id)))
    return NextResponse.json({ error: FT_T.needsConfirmation }, { status: 403 })
  const ci = classificationInput(c.input)
  const cls = classifyTransaction(ci)
  if (body.action === 'confirm' && cls.errors.length)
    return NextResponse.json({ error: cls.errors[0], errors: cls.errors }, { status: 400 })
  const patch =
    body.action === 'revoke'
      ? { classification_confirmed_at: null, classification_confirmed_by: null, classification_fingerprint: null }
      : {
          classification_confirmed_at: new Date().toISOString(),
          classification_confirmed_by: g.user.id,
          classification_fingerprint: classificationFingerprint(ci),
        }
  const { error } = await supabase.from('sales_invoices').update(patch).eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true, ...patch })
}

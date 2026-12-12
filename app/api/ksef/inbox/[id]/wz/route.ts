import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { sameSupplier, wzKey } from '@/lib/purchases/wz-core'
import { applyWzToInvoice, invoiceWzNumbers } from '@/lib/purchases/wz-server'
import { WZ_T } from '@/lib/purchases/wz-texts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

async function load(ctx: Ctx, write: boolean) {
  const user = await getRequestUser()
  if (!user) return { error: NextResponse.json({ error: WZ_T.errLogin }, { status: 401 }) }
  const { id } = await ctx.params
  const supabase = createServiceRoleClient()
  const { data: invoice } = await supabase
    .from('ksef_imported_invoices')
    .select('id, company_id, subject_type, seller_nip, xml_content, notes, wz_numbers, wz_applied_at')
    .eq('id', id)
    .maybeSingle()
  if (!invoice || invoice.subject_type !== 'Subject2') return { error: NextResponse.json({ error: WZ_T.errNoInvoice }, { status: 404 }) }
  const ok = write
    ? await hasCompanyAccess(user.id, invoice.company_id, user.role, 'documents')
    : await hasCompanyAccess(user.id, invoice.company_id, user.role, undefined, 'accounting')
  if (!ok) return { error: NextResponse.json({ error: WZ_T.errAccess }, { status: 403 }) }
  return { supabase, invoice }
}

/** GET — numery WZ odczytane z faktury i WZ powiązane z fakturą (z pozycjami i projektami). */
export async function GET(_req: NextRequest, ctx: Ctx) {
  const r = await load(ctx, false)
  if (r.error) return r.error
  const { supabase, invoice } = r
  const numbers = invoiceWzNumbers(invoice)
  const { data: notes, error } = await supabase
    .from('received_delivery_notes')
    .select('id, number, issue_date, supplier_name, lines:received_delivery_note_lines(line_no, name, quantity, unit, project:projects(id, name))')
    .eq('invoice_id', invoice.id)
    .order('issue_date')
  if (error) return NextResponse.json({ numbers, notes: [], applied_at: null, missing: [] })
  const linkedKeys = new Set((notes ?? []).map(n => wzKey(n.number as string)))
  return NextResponse.json(
    {
      numbers,
      // Numery z faktury, których WZ nie ma jeszcze w aplikacji
      missing: numbers.filter(n => !linkedKeys.has(wzKey(n))),
      notes: notes ?? [],
      applied_at: invoice.wz_applied_at ?? null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST — body { action: 'apply' } przenosi projekty z powiązanych WZ (nadpisuje opis faktury),
 *        body { action: 'link', number } wiąże z fakturą WZ o tym numerze (np. gdy faktura nie podaje numerów WZ).
 */
export async function POST(request: NextRequest, ctx: Ctx) {
  const r = await load(ctx, true)
  if (r.error) return r.error
  const { supabase, invoice } = r
  const body = (await request.json().catch(() => ({}))) as { action?: string; number?: string }
  if (body.action === 'link') {
    const key = wzKey(body.number ?? '')
    if (!key) return NextResponse.json({ error: WZ_T.errNumber }, { status: 400 })
    const { data: found } = await supabase
      .from('received_delivery_notes')
      .select('id, supplier_nip, invoice_id')
      .eq('company_id', invoice.company_id)
      .eq('number_key', key)
    const note = (found ?? []).find(n => sameSupplier(n.supplier_nip as string | null, invoice.seller_nip as string | null)) ?? null
    if (!note) return NextResponse.json({ error: WZ_T.errWzNotFound(body.number ?? '') }, { status: 404 })
    if (note.invoice_id && note.invoice_id !== invoice.id) return NextResponse.json({ error: WZ_T.errWzOtherInvoice }, { status: 409 })
    const now = new Date().toISOString()
    const { error } = await supabase.from('received_delivery_notes').update({ invoice_id: invoice.id, matched_at: now, updated_at: now }).eq('id', note.id)
    if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'apply') {
    const res = await applyWzToInvoice(invoice.id, { force: true })
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 })
    return NextResponse.json(res)
  }
  return NextResponse.json({ error: WZ_T.errAction }, { status: 400 })
}

/** DELETE ?noteId=… — odłącza WZ od faktury (opis faktury zostaje); matched_at zostaje, więc WZ nie wróci sama do tej faktury. */
export async function DELETE(request: NextRequest, ctx: Ctx) {
  const r = await load(ctx, true)
  if (r.error) return r.error
  const noteId = request.nextUrl.searchParams.get('noteId')
  if (!noteId) return NextResponse.json({ error: WZ_T.errNotFound }, { status: 400 })
  const { error } = await r.supabase
    .from('received_delivery_notes')
    .update({ invoice_id: null, matched_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', noteId)
    .eq('invoice_id', r.invoice.id)
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  return NextResponse.json({ ok: true })
}

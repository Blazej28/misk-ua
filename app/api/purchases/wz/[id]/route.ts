import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { wzKey } from '@/lib/purchases/wz-core'
import { checkInvoiceWz, linkAndApplyQuietly } from '@/lib/purchases/wz-server'
import { canTouchNote, loadNote, notFound, projectChoices, WZ_ACCESS, WZ_WRITE } from '@/lib/purchases/wz-access'
import { noteFields, saveNoteLines, type LineInput } from '@/lib/purchases/wz-save'
import { fileRouteUrl } from '@/lib/storage/private-blob'
import { WZ_T } from '@/lib/purchases/wz-texts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

async function guard(ctx: Ctx, write = false) {
  const { id } = await ctx.params
  const note = await loadNote(id)
  if (!note) return { error: notFound() }
  const g = await requireCompanyAccess(note.company_id, write ? WZ_WRITE : WZ_ACCESS)
  if (g.error) return { error: g.error }
  if (!canTouchNote(g.access, note)) return { error: notFound() }
  return { note, access: g.access }
}

/** GET — WZ z pozycjami, plikiem i powiązaną fakturą. */
export async function GET(_req: NextRequest, ctx: Ctx) {
  const r = await guard(ctx)
  if (r.error) return r.error
  const { note, access } = r
  const supabase = createServiceRoleClient()
  const [{ data: lines }, inv, choices] = await Promise.all([
    supabase
      .from('received_delivery_note_lines')
      .select('line_no, name, quantity, unit, project_id, unit_price, net_amount')
      .eq('note_id', note.id)
      .order('line_no'),
    note.invoice_id
      ? supabase
          .from('ksef_imported_invoices')
          .select('id, invoice_number, issue_date, seller_name, gross_amount, currency, wz_applied_at, wz_status')
          .eq('id', note.invoice_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    projectChoices(note.company_id, access),
  ])
  return NextResponse.json(
    {
      note: { ...note, file_url: note.file_path ? fileRouteUrl(String(note.file_path)) : null },
      lines: lines ?? [],
      invoice: access.ownOnly ? null : inv.data,
      ...choices,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * PATCH — body { number?, issue_date?, supplier_name?, supplier_nip?, notes?, lines?: [{ name, quantity, unit, project_id }] }
 * Pozycje zapisujemy w całości (lista z formularza). Po zapisie WZ szuka swojej faktury.
 */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  const r = await guard(ctx, true)
  if (r.error) return r.error
  const { note } = r
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const f = noteFields(body)
  if (body.number !== undefined && !f.number) return NextResponse.json({ error: WZ_T.errNumber }, { status: 400 })
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  for (const k of ['number', 'issue_date', 'supplier_name', 'supplier_nip', 'notes'] as const)
    if (body[k] !== undefined) update[k] = f[k]
  if (body.number !== undefined) {
    update.number_key = wzKey(f.number)
    // Zmieniony numer: stare powiązanie z fakturą mogło być błędne
    if (update.number_key !== note.number_key) Object.assign(update, { invoice_id: null, matched_at: null })
  }
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('received_delivery_notes').update(update).eq('id', note.id)
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  if (Array.isArray(body.lines)) {
    const saved = await saveNoteLines(note.id, note.company_id, body.lines as LineInput[])
    if ('error' in saved) return NextResponse.json({ error: saved.error }, { status: 400 })
  }
  // WZ już rozliczana z fakturą: porównanie od nowa i rozliczenie wraca do zatwierdzenia
  const { data: after } = await supabase
    .from('received_delivery_notes')
    .select('invoice_id')
    .eq('id', note.id)
    .maybeSingle()
  for (const inv of new Set([note.invoice_id, after?.invoice_id].filter(Boolean) as string[]))
    await checkInvoiceWz(inv, { reset: true }).catch(() => null)
  const link = await linkAndApplyQuietly(note.company_id)
  return NextResponse.json({ ok: true, ...link })
}

/** DELETE — usuwa WZ z pozycjami (opis faktury, który już z niej przyszedł, zostaje). */
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const r = await guard(ctx, true)
  if (r.error) return r.error
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('received_delivery_notes').delete().eq('id', r.note.id)
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  if (r.note.invoice_id) await checkInvoiceWz(r.note.invoice_id, { reset: true }).catch(() => null)
  return NextResponse.json({ ok: true })
}

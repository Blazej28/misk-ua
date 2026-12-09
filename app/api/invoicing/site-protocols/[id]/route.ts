import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError } from '@/lib/invoicing/api-guard'
import { invoiceStatusFor, requireCompanyProtocol, SIGNED_BUCKET } from '@/lib/invoicing/site-protocols-server'
import { readingFromSiteProtocol, siteProtocolFieldsFromBody, type SiteProtocol } from '@/lib/invoicing/site-protocols'
import { createProtocolDraft, setDraftProject } from '@/lib/invoicing/protocol-draft'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET /api/invoicing/site-protocols/[id] — protokół od protokolanta (podgląd w firmie). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireCompanyProtocol(id)
  if ('error' in a) return a.error
  const p = a.protocol
  if (p.status === 'draft') return NextResponse.json({ error: 'Protokolant jeszcze nie wysłał tego protokołu' }, { status: 404 })
  const supabase = createServiceRoleClient()
  const [{ data: writer }, invoices] = await Promise.all([
    p.writer_id ? supabase.from('protocol_writers').select('name, email').eq('id', p.writer_id).maybeSingle() : Promise.resolve({ data: null }),
    invoiceStatusFor(p.invoice_id ? [p.invoice_id] : []),
  ])
  const { data: project } = p.project_id ? await supabase.from('projects').select('id, name').eq('id', p.project_id).maybeSingle() : { data: null }
  return NextResponse.json({
    protocol: p,
    writer: writer ?? null,
    project: project ?? null,
    invoice: p.invoice_id ? (invoices.get(p.invoice_id) ?? null) : null,
  })
}

/** Szkic faktury z zatwierdzonego protokołu (z podpisanym skanem jako załącznikiem „protokół”). */
async function makeInvoice(p: SiteProtocol, userId: string): Promise<{ invoiceId: string } | { error: string }> {
  let file: { bytes: Uint8Array; mime: string; name: string } | null = null
  if (p.signed_file) {
    const { data: blob } = await createServiceRoleClient().storage.from(SIGNED_BUCKET).download(p.signed_file.path)
    if (blob) file = { bytes: new Uint8Array(await blob.arrayBuffer()), mime: p.signed_file.mime, name: p.signed_file.name }
  }
  const draft = await createProtocolDraft({ companyId: p.company_id, userId, via: 'protocol', reading: readingFromSiteProtocol(p), file })
  if ('error' in draft) return draft
  // Protokół do konkretnego projektu: faktura trafia do tego projektu
  if (p.project_id) await setDraftProject(draft.invoiceId, null, false, p.project_id).catch(() => undefined)
  return { invoiceId: draft.invoiceId }
}

/**
 * POST /api/invoicing/site-protocols/[id]
 *  { action: 'approve' } — zatwierdza protokół i od razu tworzy szkic faktury (do sprawdzenia i wystawienia)
 *  { action: 'invoice' } — szkic faktury dla zatwierdzonego protokołu bez faktury (np. gdy poprzedni usunięto)
 *  { action: 'reject', reason } — odsyła protokół protokolantowi do poprawy
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireCompanyProtocol(id, true)
  if ('error' in a) return a.error
  const p = a.protocol
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()

  if (body.action === 'reject') {
    if (p.status !== 'submitted') return NextResponse.json({ error: 'Odesłać do poprawy można tylko protokół czekający na zatwierdzenie' }, { status: 409 })
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 1000) : ''
    const { error } = await supabase.from('site_protocols').update({ status: 'rejected', reject_reason: reason || null, updated_at: now }).eq('id', id).eq('status', 'submitted')
    if (error) return dbError(error.message)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'approve' || body.action === 'invoice') {
    if (body.action === 'approve' && p.status !== 'submitted') return NextResponse.json({ error: 'Ten protokół nie czeka na zatwierdzenie' }, { status: 409 })
    if (body.action === 'invoice' && p.status !== 'approved') return NextResponse.json({ error: 'Najpierw zatwierdź protokół' }, { status: 409 })
    // Faktura już jest (i nie jest anulowana): nie tworzymy drugiej
    if (p.invoice_id) {
      const inv = (await invoiceStatusFor([p.invoice_id])).get(p.invoice_id)
      if (inv && inv.status !== 'cancelled') return NextResponse.json({ invoice_id: p.invoice_id })
    }
    if (body.action === 'approve') {
      // Blokada przed podwójnym kliknięciem: zatwierdza tylko pierwsze żądanie
      const { data: locked, error } = await supabase
        .from('site_protocols')
        .update({ status: 'approved', approved_at: now, approved_by: a.userId, reject_reason: null, updated_at: now })
        .eq('id', id)
        .eq('status', 'submitted')
        .select('id')
      if (error) return dbError(error.message)
      if (!locked?.length) return NextResponse.json({ error: 'Protokół został już zatwierdzony' }, { status: 409 })
    }
    const made = await makeInvoice(p, a.userId)
    if ('error' in made) return NextResponse.json({ error: `Protokół zatwierdzony, ale nie udało się utworzyć faktury: ${made.error}`, approved: true }, { status: 400 })
    await supabase.from('site_protocols').update({ invoice_id: made.invoiceId, updated_at: new Date().toISOString() }).eq('id', id)
    return NextResponse.json({ invoice_id: made.invoiceId })
  }

  return NextResponse.json({ error: 'Nieznana operacja' }, { status: 400 })
}

/**
 * PATCH /api/invoicing/site-protocols/[id] — firma poprawia treść protokołu przed wystawieniem faktury
 * (np. przedstawiciele stron zamiast kropek, okres, prace, uwagi). Po wystawionej fakturze – bez zmian.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireCompanyProtocol(id, true)
  if ('error' in a) return a.error
  const p = a.protocol
  if (p.status === 'draft') return NextResponse.json({ error: 'Protokolant jeszcze nie wysłał tego protokołu' }, { status: 409 })
  if (p.invoice_id) {
    const inv = (await invoiceStatusFor([p.invoice_id])).get(p.invoice_id)
    if (inv && inv.status === 'issued') return NextResponse.json({ error: 'Faktura do tego protokołu jest już wystawiona – protokołu nie można zmienić' }, { status: 409 })
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const fields = siteProtocolFieldsFromBody(body)
  if ('error' in fields) return NextResponse.json({ error: fields.error }, { status: 400 })
  if (!Object.keys(fields).length) return NextResponse.json({ error: 'Brak zmian' }, { status: 400 })
  const { error } = await createServiceRoleClient()
    .from('site_protocols')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

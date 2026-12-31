import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError } from '@/lib/invoicing/api-guard'
import {
  companyBasics,
  contractorByNip,
  contractorRepresentative,
  invoiceStatusFor,
  protocolInvoices,
  linkProtocolInvoice,
  protocolInvoiceCandidates,
  requireCompanyProtocol,
  SIGNED_BUCKET,
} from '@/lib/invoicing/site-protocols-server'
import { readProtocol } from '@/lib/invoicing/protocol-ai'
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
  if (p.status === 'draft')
    return NextResponse.json({ error: 'Protokolant jeszcze nie wysłał tego protokołu' }, { status: 404 })
  const supabase = createServiceRoleClient()
  const [{ data: writer }, invoices, contractorRep] = await Promise.all([
    p.writer_id
      ? supabase.from('protocol_writers').select('name, email').eq('id', p.writer_id).maybeSingle()
      : Promise.resolve({ data: null }),
    protocolInvoices([p]),
    contractorRepresentative(p.company_id),
  ])
  const { data: project } = p.project_id
    ? await supabase.from('projects').select('id, name').eq('id', p.project_id).maybeSingle()
    : { data: null }
  return NextResponse.json({
    protocol: p,
    writer: writer ?? null,
    project: project ?? null,
    invoice: invoices.get(p.id) ?? null,
    contractor_rep: contractorRep,
  })
}

/** Szkic faktury z zatwierdzonego protokołu (z podpisanym skanem jako załącznikiem „protokół”). */
async function makeInvoice(p: SiteProtocol, userId: string): Promise<{ invoiceId: string } | { error: string }> {
  let file: { bytes: Uint8Array; mime: string; name: string } | null = null
  if (p.signed_file) {
    const { data: blob } = await createServiceRoleClient().storage.from(SIGNED_BUCKET).download(p.signed_file.path)
    if (blob)
      file = { bytes: new Uint8Array(await blob.arrayBuffer()), mime: p.signed_file.mime, name: p.signed_file.name }
  }
  const draft = await createProtocolDraft({
    companyId: p.company_id,
    userId,
    via: 'protocol',
    reading: readingFromSiteProtocol(p),
    file,
    autoCreateProject: !p.project_id,
  })
  if ('error' in draft) return draft
  // Protokół do konkretnego projektu: faktura trafia do tego projektu
  if (p.project_id) await setDraftProject(draft.invoiceId, null, false, p.project_id).catch(() => undefined)
  else {
    // Projekt dobrany albo utworzony dla faktury zapisujemy też przy protokole
    const { data: inv } = await createServiceRoleClient()
      .from('sales_invoices')
      .select('project_id')
      .eq('id', draft.invoiceId)
      .maybeSingle()
    if (inv?.project_id)
      await createServiceRoleClient().from('site_protocols').update({ project_id: inv.project_id }).eq('id', p.id)
  }
  return { invoiceId: draft.invoiceId }
}

/**
 * POST /api/invoicing/site-protocols/[id]
 *  { action: 'approve' } — zatwierdza protokół i od razu tworzy szkic faktury (do sprawdzenia i wystawienia)
 *  { action: 'invoice' } — szkic faktury dla zatwierdzonego protokołu bez faktury (np. gdy poprzedni usunięto)
 *  { action: 'reject', reason } — odsyła protokół protokolantowi do poprawy
 *  { action: 'link', invoice_id } — „Podepnij fakturę”: istniejąca faktura do tego protokołu (np. wystawiona wcześniej poza protokołem)
 *  { action: 'unlink' } — „Odepnij fakturę” (faktura zostaje, protokół wraca do „Zatwierdzony” bez faktury)
 *  { action: 'reread' } — „Odczytaj ponownie ze skanu”: numer, przedstawiciele i uwagi dokładnie jak w podpisanym skanie
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireCompanyProtocol(id, true)
  if ('error' in a) return a.error
  const p = a.protocol
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()

  if (body.action === 'link') {
    if (p.status === 'draft')
      return NextResponse.json({ error: 'Protokolant jeszcze nie wysłał tego protokołu' }, { status: 409 })
    const invoiceId = typeof body.invoice_id === 'string' ? body.invoice_id : ''
    const ok = (await protocolInvoiceCandidates(p)).some(c => c.id === invoiceId)
    if (!ok)
      return NextResponse.json(
        { error: 'Tej faktury nie można podpiąć (inny zleceniodawca, anulowana albo już przy innym protokole)' },
        { status: 409 },
      )
    const err = await linkProtocolInvoice(p, invoiceId, a.userId)
    if (err) return dbError(err)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'unlink') {
    if (!p.invoice_id) return NextResponse.json({ ok: true })
    const { error } = await supabase.from('site_protocols').update({ invoice_id: null, updated_at: now }).eq('id', id)
    if (error) return dbError(error.message)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'reread') {
    // Numer, przedstawiciele i uwagi to dane z dokumentu (kwoty się nie zmieniają) – także po wystawieniu faktury
    if (!p.signed_file) return NextResponse.json({ error: 'Ten protokół nie ma skanu' }, { status: 409 })
    const { data: blob } = await supabase.storage.from(SIGNED_BUCKET).download(p.signed_file.path)
    if (!blob) return apiError(502, 'file_open_failed')
    const reading = await readProtocol({
      file: { bytes: new Uint8Array(await blob.arrayBuffer()), mime: p.signed_file.mime },
      company: await companyBasics(p.company_id),
      companyId: p.company_id,
    })
    if ('error' in reading) return NextResponse.json({ error: reading.error }, { status: 422 })
    // Tylko dane z dokumentu zleceniodawcy; prace i kwoty zostają (mogły być już poprawione ręcznie)
    const patch: Record<string, unknown> = { notes: reading.remarks ?? null, updated_at: now }
    if (reading.protocol_number) patch.number = reading.protocol_number
    if (reading.client_representative) patch.client_representative = reading.client_representative
    if (reading.contractor_representative) patch.contractor_representative = reading.contractor_representative
    if (!p.site && reading.site) patch.site = reading.site
    if (!p.contract_number && reading.contract_number) patch.contract_number = reading.contract_number
    const known = await contractorByNip(p.company_id, p.client_nip || reading.buyer_nip)
    if (known) patch.client_name = known.name
    const { error } = await supabase.from('site_protocols').update(patch).eq('id', id)
    if (error) return dbError(error.message)
    return NextResponse.json({ ok: true, number: (patch.number as string) ?? p.number })
  }

  if (body.action === 'reject') {
    if (p.status !== 'submitted')
      return NextResponse.json(
        { error: 'Odesłać do poprawy można tylko protokół czekający na zatwierdzenie' },
        { status: 409 },
      )
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 1000) : ''
    const { error } = await supabase
      .from('site_protocols')
      .update({ status: 'rejected', reject_reason: reason || null, updated_at: now })
      .eq('id', id)
      .eq('status', 'submitted')
    if (error) return dbError(error.message)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'approve' || body.action === 'invoice') {
    if (body.action === 'approve' && p.status !== 'submitted')
      return NextResponse.json({ error: 'Ten protokół nie czeka na zatwierdzenie' }, { status: 409 })
    if (body.action === 'invoice' && p.status !== 'approved')
      return NextResponse.json({ error: 'Najpierw zatwierdź protokół' }, { status: 409 })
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
    if ('error' in made)
      return NextResponse.json(
        { error: `Protokół zatwierdzony, ale nie udało się utworzyć faktury: ${made.error}`, approved: true },
        { status: 400 },
      )
    await supabase
      .from('site_protocols')
      .update({ invoice_id: made.invoiceId, updated_at: new Date().toISOString() })
      .eq('id', id)
    return NextResponse.json({ invoice_id: made.invoiceId })
  }

  return apiError(400, 'unknown_operation')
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
  if (p.status === 'draft')
    return NextResponse.json({ error: 'Protokolant jeszcze nie wysłał tego protokołu' }, { status: 409 })
  if (p.invoice_id) {
    const inv = (await invoiceStatusFor([p.invoice_id])).get(p.invoice_id)
    if (inv && ['issued', 'paid'].includes(inv.status))
      return NextResponse.json(
        { error: 'Faktura do tego protokołu jest już wystawiona – protokołu nie można zmienić' },
        { status: 409 },
      )
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const fields = siteProtocolFieldsFromBody(body)
  if ('error' in fields) return NextResponse.json({ error: fields.error }, { status: 400 })
  // Firma może poprawić numer (np. na numer z protokołu zleceniodawcy); protokolant – nie
  if (typeof body.number === 'string') {
    const number = body.number.replace(/\s+/g, ' ').trim().slice(0, 60)
    if (!number) return NextResponse.json({ error: 'Podaj numer protokołu' }, { status: 400 })
    fields.number = number
  }
  if (!Object.keys(fields).length) return apiError(400, 'no_changes')
  // JDG: przedstawicielem wykonawcy jest zawsze właściciel
  const rep = await contractorRepresentative(p.company_id)
  if (rep.fixed && 'contractor_representative' in fields) fields.contractor_representative = rep.name
  const { error } = await createServiceRoleClient()
    .from('site_protocols')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

/**
 * DELETE /api/invoicing/site-protocols/[id] — firma usuwa protokół (np. wstępny albo pomyłkowy).
 * Nie da się, gdy jest do niego wystawiona faktura; szkic faktury zostaje w Sprzedaży, a plik z „Moje dokumenty” – w dokumentach.
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireCompanyProtocol(id, true)
  if ('error' in a) return a.error
  const p = a.protocol
  if (p.invoice_id) {
    const inv = (await invoiceStatusFor([p.invoice_id])).get(p.invoice_id)
    if (inv && ['issued', 'paid'].includes(inv.status))
      return NextResponse.json(
        { error: 'Do protokołu jest wystawiona faktura – najpierw ją odepnij albo anuluj' },
        { status: 409 },
      )
  }
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('site_protocols').delete().eq('id', id)
  if (error) return dbError(error.message)
  // Plik usuwamy tylko z katalogu protokołów (skan podpięty z faktury zostaje przy fakturze)
  if (p.signed_file?.path.startsWith(`${p.company_id}/site-protocols/`))
    await supabase.storage
      .from(SIGNED_BUCKET)
      .remove([p.signed_file.path])
      .catch(() => undefined)
  return NextResponse.json({ ok: true })
}

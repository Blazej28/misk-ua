import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { accountantBlockedModule, ACCOUNTANT_HIDDEN_MESSAGE } from '@/lib/auth/accountant-hidden'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { documentFileBytes } from '@/lib/documents/photo-purchase'
import { contentMime } from '@/lib/files/mime'
import { readProtocol, PROTOCOL_FILE_TYPES } from '@/lib/invoicing/protocol-ai'
import { createProtocolDraft } from '@/lib/invoicing/protocol-draft'
import { companyBasics, invoiceStatusFor } from '@/lib/invoicing/site-protocols-server'
import { moveDocumentToProtocols } from '@/lib/documents/protocol-move'
import { DP_T } from '@/lib/documents/protocol-texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/documents/:id/protocol – protokół (albo „Inny dokument”) z „Moje dokumenty”:
 *  { action: 'invoice' } – „Wystaw fakturę na podstawie”: AI czyta plik jak „Z protokołu (AI)” i tworzy SZKIC
 *     faktury sprzedaży (nic się nie wystawia ani nie wysyła). Dokument dostaje rodzaj „Protokół” i link do szkicu.
 *  { action: 'move', writer_id? } – „Przenieś do Protokołów”: nowy protokół w Faktury → Protokoły odbioru robót
 *     (dane z odczytu AI, plik jako podpisany skan), do zatwierdzenia; opcjonalnie przypisany protokolantowi.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'invoices', write: true })
  if (g.error) return g.error
  const companyId = g.companyId
  if (!companyId) return jsonError(400, DP_T.noCompany)
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = body.action
  if (action !== 'invoice' && action !== 'move') return jsonError(400, DP_T.unknownAction)

  const supabase = createServiceRoleClient()
  const { data: picked } = await supabase.from('documents').select('*').eq('id', id).maybeSingle()
  if (!picked) return jsonError(404, DP_T.notFound)
  if (picked.ksef_invoice_id) return jsonError(409, DP_T.isPurchase)

  // Oryginał protokołu i jego kopie z pieczątką/podpisem to osobne dokumenty – fakturę robimy z najnowszej
  // podpisanej wersji (ona idzie jako załącznik faktury) i spinamy z nią cały „ród”, żeby nie powstała druga.
  const family = await signedFamily(supabase, companyId, picked)
  const doc = family[0] as typeof picked

  if (action === 'invoice') {
    // Szkic / faktura już jest (i nie jest anulowana): nie tworzymy drugiej
    const linked = [...new Set(family.map(d => d.sales_invoice_id as string | null).filter((x): x is string => !!x))]
    if (linked.length) {
      const st = await invoiceStatusFor(linked)
      const live = linked.find(x => {
        const inv = st.get(x)
        return inv && inv.status !== 'cancelled'
      })
      if (live) {
        const missing = family.filter(d => d.sales_invoice_id !== live).map(d => d.id as string)
        if (missing.length)
          await supabase
            .from('documents')
            .update({ sales_invoice_id: live, updated_at: new Date().toISOString() })
            .in('id', missing)
        return NextResponse.json({ invoiceId: live, existing: true })
      }
    }
  }

  if (action === 'move') {
    const off = await moduleDisabledMessage(companyId, 'site_protocols')
    if (off) return jsonError(403, off)
    if (accountantBlockedModule(g.access.role, 'site_protocols')) return jsonError(403, ACCOUNTANT_HIDDEN_MESSAGE)
    let writerId: string | null = null
    if (typeof body.writer_id === 'string' && body.writer_id) {
      const { data: w } = await supabase
        .from('protocol_writers')
        .select('id, company_id, status')
        .eq('id', body.writer_id)
        .maybeSingle()
      if (!w || w.company_id !== companyId || w.status === 'revoked') return jsonError(400, DP_T.badWriter)
      writerId = w.id as string
    }
    // Faktura już zrobiona z tego protokołu (np. krok 3 w Poczcie) – protokół dostaje ją od razu
    const linked = [...new Set(family.map(d => d.sales_invoice_id as string | null).filter((x): x is string => !!x))]
    const st = linked.length ? await invoiceStatusFor(linked) : null
    const invoiceId =
      linked.find(x => {
        const inv = st?.get(x)
        return inv && inv.status !== 'cancelled'
      }) ?? null
    const r = await moveDocumentToProtocols({
      companyId,
      doc,
      userId: g.access.user.id,
      writerId,
      approved: body.signed_both === true,
      invoiceId,
      familyIds: family.map(d => d.id as string),
    })
    if ('error' in r) return jsonError(r.status, r.error)
    return NextResponse.json(r)
  }

  if (!doc.file_path && !doc.file_url) return jsonError(400, DP_T.noFile)
  const file = await documentFileBytes(doc)
  if (!file) return jsonError(502, DP_T.downloadFailed)
  const mime = contentMime(
    PROTOCOL_FILE_TYPES.includes(doc.mime_type ?? '') ? doc.mime_type : file.mime,
    file.bytes,
    PROTOCOL_FILE_TYPES,
  )
  if (!PROTOCOL_FILE_TYPES.includes(mime)) return jsonError(400, DP_T.badType)
  const name = String(doc.original_file_name || doc.file_name || 'protokol').slice(0, 200)

  const company = await companyBasics(companyId)
  const reading = await readProtocol({ file: { bytes: file.bytes, mime }, company, companyId })
  if ('error' in reading) return jsonError(422, reading.error)
  if (reading.is_invoice && !reading.is_protocol) return jsonError(422, DP_T.isInvoice)

  const now = new Date().toISOString()
  // Rodzaj „Protokół” (gdy AI wcześniej dało „Inny dokument”)
  const markProtocol = async (extra: Record<string, unknown> = {}) => {
    const patch: Record<string, unknown> = { updated_at: now, ...extra }
    if (!['protocol', 'sales_invoice'].includes(String(doc.document_type))) patch.document_type = 'protocol'
    await supabase.from('documents').update(patch).eq('id', doc.id)
  }

  if (action === 'invoice') {
    if (!reading.items.length) return jsonError(422, DP_T.noItems)
    const draft = await createProtocolDraft({
      companyId,
      userId: g.access.user.id,
      reading,
      file: { bytes: file.bytes, mime, name },
      strictProject: !doc.project_id,
    })
    if ('error' in draft) return jsonError(400, draft.error)
    await markProtocol({ sales_invoice_id: draft.invoiceId })
    const others = family.slice(1).map(d => d.id as string)
    if (others.length)
      await supabase.from('documents').update({ sales_invoice_id: draft.invoiceId, updated_at: now }).in('id', others)
    return NextResponse.json({ invoiceId: draft.invoiceId, summary: draft.summary })
  }
  return jsonError(400, DP_T.unknownAction)
}

type DocRow = Record<string, unknown> & { id: string }
const UUID = /^[0-9a-f-]{36}$/i

/**
 * Dokument + wszystkie jego wersje z pieczątką/podpisem (company_stamp_uses: source → result), najnowsza
 * podpisana wersja na początku. Gdy kopii nie ma – tylko ten dokument.
 */
async function signedFamily(
  supabase: ReturnType<typeof createServiceRoleClient>,
  companyId: string,
  start: DocRow,
): Promise<DocRow[]> {
  const ids = new Set<string>([start.id])
  const uses: { source_id: string; result_id: string; created_at: string }[] = []
  let frontier = [start.id]
  for (let round = 0; round < 3 && frontier.length; round++) {
    const list = frontier.filter(x => UUID.test(x)).join(',')
    if (!list) break
    const { data } = await supabase
      .from('company_stamp_uses')
      .select('source_id, result_id, created_at')
      .eq('company_id', companyId)
      .eq('source_kind', 'document')
      .eq('result_kind', 'document')
      .or(`source_id.in.(${list}),result_id.in.(${list})`)
      .limit(50)
    const next: string[] = []
    for (const u of (data ?? []) as typeof uses) {
      if (!u.source_id || !u.result_id) continue
      if (!uses.some(x => x.source_id === u.source_id && x.result_id === u.result_id)) uses.push(u)
      for (const x of [u.source_id, u.result_id])
        if (!ids.has(x)) {
          ids.add(x)
          next.push(x)
        }
    }
    frontier = next
  }
  if (ids.size === 1) return [start]
  const { data: rows } = await supabase
    .from('documents')
    .select('*')
    .eq('company_id', companyId)
    .in('id', [...ids])
  const docs = ((rows ?? []) as DocRow[]).filter(d => !d.ksef_invoice_id && (d.file_path || d.file_url))
  if (!docs.some(d => d.id === start.id)) docs.push(start)
  // Najnowsza podpisana kopia (wynik ostatniego użycia pieczątki, który wciąż istnieje)
  const newest = uses
    .slice()
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(u => docs.find(d => d.id === u.result_id))
    .find(Boolean)
  const first = newest ?? start
  return [first, ...docs.filter(d => d.id !== first.id)]
}

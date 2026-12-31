import { apiError } from '@/lib/http/api-errors'
import { after, NextRequest, NextResponse } from 'next/server'
import { notifyProtocolSubmitted } from '@/lib/invoicing/site-protocol-notify'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  companyBasics,
  contractorRepresentative,
  ownWriterApproves,
  protocolInvoices,
  requireOwnProtocol,
  SIGNED_BUCKET,
  writerProjectFor,
  contractNumberFor,
} from '@/lib/invoicing/site-protocols-server'
import {
  missingForSubmit,
  siteProtocolFieldsFromBody,
  writerCanEdit,
  type SiteProtocol,
} from '@/lib/invoicing/site-protocols'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/protokolant/protocols/[id] — własny protokół protokolanta (+ numer faktury, gdy wystawiona). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireOwnProtocol(id)
  if ('error' in a) return a.error
  const { company_id, invoice_id, ...p } = a.protocol
  const [company, invoices, contractorRep] = await Promise.all([
    companyBasics(company_id),
    protocolInvoices([a.protocol]),
    contractorRepresentative(company_id),
  ])
  const inv = invoices.get(a.protocol.id)
  return NextResponse.json(
    {
      protocol: {
        ...p,
        company_id,
        signed_file: p.signed_file
          ? { name: p.signed_file.name, mime: p.signed_file.mime, size: p.signed_file.size }
          : null,
      },
      company_name: company.name,
      contractor_rep: contractorRep,
      invoice:
        inv && ['issued', 'paid'].includes(inv.status)
          ? { number: inv.number, gross_total: inv.gross_total, currency: inv.currency }
          : null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** PATCH /api/protokolant/protocols/[id] { …pola, submit? } — poprawki, dopóki firma nie zatwierdziła protokołu. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireOwnProtocol(id, true)
  if ('error' in a) return a.error
  const p = a.protocol
  if (!writerCanEdit(p.status)) return apiError(409, 'protocol_approved')
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const fields = siteProtocolFieldsFromBody(body)
  if ('error' in fields) return NextResponse.json({ error: fields.error }, { status: 400 })
  const proj = await writerProjectFor(a.writer.id, 'project_id' in body ? body.project_id : p.project_id, true)
  if ('error' in proj) return NextResponse.json({ error: proj.error }, { status: 400 })
  const contract = contractNumberFor(
    proj.project,
    'contract_number' in fields ? fields.contract_number : p.contract_number,
  )
  if (contract !== undefined) fields.contract_number = contract
  // JDG: przedstawicielem wykonawcy jest zawsze właściciel
  const rep = await contractorRepresentative(p.company_id)
  if (rep.fixed) fields.contractor_representative = rep.name
  const merged = { ...p, ...fields } as SiteProtocol
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = { ...fields, project_id: proj.project?.id ?? null, updated_at: now }
  if (body.submit === true) {
    const missing = missingForSubmit(merged)
    if (missing) return NextResponse.json({ error: missing }, { status: 400 })
    patch.status = 'submitted'
    patch.submitted_at = now
  }
  // Właściciel / fakturzysta z własnej firmy: wysłany protokół od razu zatwierdzony
  const approve = body.submit === true && (await ownWriterApproves(a.writer, a.user.id))
  if (approve)
    Object.assign(patch, { status: 'approved', approved_at: now, approved_by: a.user.id, reject_reason: null })
  // Poprawiony protokół wraca do firmy jako nowa wersja do zatwierdzenia
  const { data, error } = await createServiceRoleClient()
    .from('site_protocols')
    .update(patch)
    .eq('id', id)
    .in('status', ['draft', 'submitted', 'rejected'])
    .select('id, status')
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  if (!data?.length) return apiError(409, 'protocol_approved')
  if (body.submit === true && !approve)
    after(() =>
      notifyProtocolSubmitted({
        companyId: p.company_id,
        protocolId: p.id,
        number: p.number,
        writerName: a.writer.name,
        site: merged.site,
        clientName: merged.client_name,
        netTotal: Number(merged.net_total ?? 0),
        // Ponowne wysłanie (po odesłaniu do poprawy albo z poprawkami) to „poprawiony protokół”
        corrected: p.status !== 'draft',
      }),
    )
  return NextResponse.json({ ok: true, status: data[0].status })
}

/** DELETE — usunięcie szkicu (wysłanych do firmy protokołów protokolant nie usuwa). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireOwnProtocol(id, true)
  if ('error' in a) return a.error
  // Protokolant usuwa swój protokół, dopóki firma go nie zatwierdziła (szkic, wysłany, do poprawy)
  if (a.protocol.status === 'approved' || a.protocol.invoice_id)
    return NextResponse.json(
      { error: 'Firma zatwierdziła już ten protokół – usunąć go może tylko firma' },
      { status: 409 },
    )
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('site_protocols')
    .delete()
    .eq('id', id)
    .neq('status', 'approved')
    .is('invoice_id', null)
    .is('ksef_invoice_id', null)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  // Plik usuwamy tylko z katalogu protokołów (skan podpięty z faktury zostaje przy fakturze)
  if (a.protocol.signed_file?.path.startsWith(`${a.protocol.company_id}/site-protocols/`))
    await supabase.storage
      .from(SIGNED_BUCKET)
      .remove([a.protocol.signed_file.path])
      .catch(() => undefined)
  return NextResponse.json({ ok: true })
}

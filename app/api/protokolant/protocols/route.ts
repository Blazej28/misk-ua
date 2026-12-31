import { after, NextRequest, NextResponse } from 'next/server'
import { notifyProtocolSubmitted } from '@/lib/invoicing/site-protocol-notify'
import {
  insertSiteProtocol,
  ownWriterApproves,
  requireWriter,
  writerProjectFor,
  contractNumberFor,
} from '@/lib/invoicing/site-protocols-server'
import { missingForSubmit, siteProtocolFieldsFromBody, type SiteProtocol } from '@/lib/invoicing/site-protocols'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

/** POST /api/protokolant/protocols { company_id, …pola, submit? } — nowy protokół (submit: od razu wysłany do firmy). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const w = await requireWriter(companyId)
  if ('error' in w) return w.error
  const fields = siteProtocolFieldsFromBody(body)
  if ('error' in fields) return NextResponse.json({ error: fields.error }, { status: 400 })
  const proj = await writerProjectFor(w.writer.id, body.project_id, true)
  if ('error' in proj) return NextResponse.json({ error: proj.error }, { status: 400 })
  const contract = contractNumberFor(proj.project, 'contract_number' in fields ? fields.contract_number : null)
  if (contract !== undefined) fields.contract_number = contract
  const protocolDate = typeof fields.protocol_date === 'string' ? fields.protocol_date : todayInCountry()
  const submit = body.submit === true
  if (submit) {
    const missing = missingForSubmit({
      items: (fields.items ?? []) as SiteProtocol['items'],
      client_name: (fields.client_name as string | null) ?? null,
      protocol_date: protocolDate,
    })
    if (missing) return NextResponse.json({ error: missing }, { status: 400 })
  }
  const now = new Date().toISOString()
  // Właściciel / fakturzysta z własnej firmy: wysłany protokół od razu zatwierdzony (bez powiadomienia samego siebie)
  const approve = submit && (await ownWriterApproves(w.writer, w.user.id))
  const r = await insertSiteProtocol({
    ...fields,
    project_id: proj.project?.id ?? null,
    protocol_date: protocolDate,
    company_id: companyId!,
    writer_id: w.writer.id,
    created_by: w.user.id,
    status: approve ? 'approved' : submit ? 'submitted' : 'draft',
    submitted_at: submit ? now : null,
    ...(approve ? { approved_at: now, approved_by: w.user.id } : {}),
  })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 500 })
  if (submit && !approve)
    after(() =>
      notifyProtocolSubmitted({
        companyId: companyId!,
        protocolId: r.id,
        number: r.number,
        writerName: w.writer.name,
        site: (fields.site as string | null) ?? null,
        clientName: (fields.client_name as string | null) ?? null,
        netTotal: Number(fields.net_total ?? 0),
        corrected: false,
      }),
    )
  return NextResponse.json({ ...r, approved: approve })
}

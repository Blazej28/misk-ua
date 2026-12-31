import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, ownsRecord, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { analyzeDocument } from '@/lib/documents/analyze'
import { documentFileBytes } from '@/lib/documents/photo-purchase'
import { upsertPolicyFromDocument } from '@/lib/documents/policy'
import { contentMime } from '@/lib/files/mime'

import { NA_SRV } from '@/lib/documents/next-actions-texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const READABLE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

/**
 * POST /api/documents/:id/to-policy – „Co z tym zrobić?” → „Dodaj do polisy”:
 * { policyId } – dopina dokument (OWU, IPID, klauzula, potwierdzenie) do wybranej polisy z „Moje polisy”,
 *   a gdy polisa nie ma jeszcze pliku, ten dokument staje się jej plikiem;
 * { auto: true } – AI czyta dokument: ten sam numer → dopięcie / kontynuacja / aneks, nowy numer → nowa polisa
 *   (ta sama logika co „Dodaj dokument” z „Dodaj też do Moje polisy”).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'documents', ownOnly: true, write: true })
  if (g.error) return g.error
  const companyId = g.companyId
  if (!companyId) return jsonError(400, NA_SRV.noCompany)
  if (!g.access.isSuperAdmin && !g.access.permissions.includes('fleet')) return jsonError(403, NA_SRV.noFleet)
  const off = await moduleDisabledMessage(companyId, 'insurance')
  if (off) return jsonError(403, off)
  const body = (await request.json().catch(() => ({}))) as { policyId?: string; auto?: boolean }
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase.from('documents').select('*').eq('id', id).single()
  if (!doc || !ownsRecord(g.access, doc.uploaded_by)) return jsonError(404, NA_SRV.notFound)

  const link = async (policyId: string) => {
    const patch: Record<string, unknown> = { insurance_policy_id: policyId, updated_at: new Date().toISOString() }
    // „Inny” dokument przy polisie staje się dokumentem polisy (faktury i umowy zostają sobą)
    if (['other', 'non_accounting', 'unreadable'].includes(String(doc.document_type))) patch.document_type = 'policy'
    await supabase.from('documents').update(patch).eq('id', id)
  }

  if (typeof body.policyId === 'string' && body.policyId) {
    const { data: p } = await supabase
      .from('insurance_policies')
      .select('id, company_id, policy_number, insurer_name, document_url, document_name')
      .eq('id', body.policyId)
      .maybeSingle()
    if (!p || p.company_id !== companyId) return jsonError(400, NA_SRV.policyForeign)
    await link(p.id)
    const url = String(doc.file_url ?? '')
    if (!p.document_url && url.startsWith(`/api/files/documents/${companyId}/`)) {
      await supabase
        .from('insurance_policies')
        .update({ document_url: url, document_name: doc.file_name, updated_at: new Date().toISOString() })
        .eq('id', p.id)
    }
    return NextResponse.json({
      ok: true,
      policyId: p.id,
      label: NA_SRV.policyLabel(p.insurer_name, p.policy_number),
      message: NA_SRV.linked(p.policy_number),
    })
  }

  if (!body.auto) return jsonError(400, NA_SRV.pickPolicy)
  const file = await documentFileBytes(doc)
  if (!file) return jsonError(502, NA_SRV.downloadFailed)
  const mime = contentMime(READABLE.includes(doc.mime_type ?? '') ? doc.mime_type : file.mime, file.bytes, READABLE)
  if (!READABLE.includes(mime)) return jsonError(400, NA_SRV.policyNotReadable)
  const { data: company } = await supabase.from('companies').select('name, nip').eq('id', companyId).maybeSingle()
  const analysis = await analyzeDocument({
    file: { bytes: file.bytes, mime, name: String(doc.original_file_name || doc.file_name || 'policy') },
    company: { name: company?.name ?? '', nip: company?.nip ?? null },
    hint: [doc.file_name, doc.description, NA_SRV.policyHint],
    companyId,
    userId: g.access.user.id,
  })
  const ai = analysis.policy
  if (!ai) return jsonError(422, NA_SRV.policyNotFound)
  const result = await upsertPolicyFromDocument({
    companyId,
    userId: g.access.user.id,
    documentUrl: (doc.file_url as string | null) ?? null,
    documentName: String(doc.file_name),
    description: (doc.description as string | null) ?? null,
    data: ai,
  })
  if (!result.policyId) return jsonError(422, result.message)
  await link(result.policyId)
  const { data: p } = await supabase
    .from('insurance_policies')
    .select('policy_number, insurer_name')
    .eq('id', result.policyId)
    .maybeSingle()
  return NextResponse.json({
    ok: true,
    policyId: result.policyId,
    action: result.action,
    expired: !!result.expired,
    label: p ? NA_SRV.policyLabel(p.insurer_name, p.policy_number) : '',
    message: result.message,
  })
}

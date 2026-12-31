import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { DOC_ACTIONS, detectKind, type DocAction } from '@/lib/documents/next-actions-core'
import { decisionKeys } from '@/lib/documents/doc-decisions'

export const dynamic = 'force-dynamic'

/**
 * POST /api/documents/next-actions/learn – zapamiętanie wyboru w „Co z tym zrobić?”: body { companyId, ids, action, texts? }.
 * Zapisuje decyzję z kluczami dokumentu (nadawca maila, kontrahent, rodzaj) i celem (polisa / projekt już przypięte
 * do dokumentu). Uczenie nie może przeszkadzać w pracy: każdy błąd = cicha odpowiedź 200.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    companyId?: string
    ids?: unknown
    action?: unknown
    texts?: unknown
  }
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { permission: 'documents', write: true })
  if (g.error) return g.error
  const action =
    typeof body.action === 'string' && (DOC_ACTIONS as readonly string[]).includes(body.action)
      ? (body.action as DocAction)
      : null
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 30) : []
  if (!action || !ids.length) return NextResponse.json({ ok: false })
  const texts = Array.isArray(body.texts)
    ? body.texts
        .filter((x): x is string => typeof x === 'string')
        .map(s => s.slice(0, 500))
        .slice(0, 5)
    : []
  try {
    const supabase = createServiceRoleClient()
    let q = supabase
      .from('documents')
      .select(
        'id, file_name, original_file_name, document_type, tax_authority, counterparty, description, insurance_policy_id, project_id, uploaded_by',
      )
      .eq('company_id', companyId!)
      .in('id', ids)
    if (g.access.ownOnly) q = q.eq('uploaded_by', g.access.user.id)
    const { data } = await q
    const s = (v: unknown) => (typeof v === 'string' ? v : '')
    const mailText = texts.join(' ')
    const rows = ((data ?? []) as Record<string, unknown>[])
      .map(d => {
        const name = s(d.original_file_name) || s(d.file_name)
        const { kind, confident } = detectKind({
          documentType: s(d.document_type) || null,
          taxAuthority: s(d.tax_authority) || null,
          fileName: name,
          texts: [mailText, s(d.counterparty), s(d.description)],
        })
        const keys = decisionKeys({ kind, confident, texts, counterparty: s(d.counterparty) })
        const target = action === 'policy' ? s(d.insurance_policy_id) : action === 'project' ? s(d.project_id) : ''
        return {
          company_id: companyId!,
          document_id: String(d.id),
          user_id: g.access.user.id,
          keys,
          action,
          target_id: target || null,
        }
      })
      .filter(r => r.keys.length)
    if (rows.length) await supabase.from('miska_document_decisions').insert(rows)
  } catch {
    // tabela jeszcze bez migracji albo chwilowy błąd – nic nie psujemy
  }
  return NextResponse.json({ ok: true })
}

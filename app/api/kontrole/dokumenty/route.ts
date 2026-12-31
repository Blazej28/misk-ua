import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'

export const dynamic = 'force-dynamic'

/** GET /api/kontrole/dokumenty?company_id&q – do wyboru dokumentów z Moich dokumentów (najnowsze 60, szukanie po nazwie). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  const q = (sp.get('q') ?? '')
    .replace(/[%,()*\\]/g, ' ')
    .trim()
    .slice(0, 60)
  let query = createServiceRoleClient()
    .from('documents')
    .select('id, description, original_file_name, file_name, counterparty, doc_date, created_at, document_type')
    .eq('company_id', companyId!)
    .is('superseded_at', null)
    .order('created_at', { ascending: false })
    .limit(60)
  if (q)
    query = query.or(
      `description.ilike.%${q}%,original_file_name.ilike.%${q}%,file_name.ilike.%${q}%,counterparty.ilike.%${q}%`,
    )
  const [{ data }, hidden] = await Promise.all([query, hiddenHrDocumentIds(g.access, companyId!)])
  return NextResponse.json({
    documents: (data ?? [])
      .filter(d => !hidden.has(String(d.id)))
      .map(d => ({
        id: String(d.id),
        name: String(d.description || d.original_file_name || d.file_name || ''),
        counterparty: (d.counterparty as string | null) ?? null,
        date: ((d.doc_date as string | null) ?? String(d.created_at).slice(0, 10)) || null,
        type: (d.document_type as string | null) ?? null,
      })),
  })
}

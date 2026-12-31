import { NextRequest, NextResponse } from 'next/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { apiError } from '@/lib/http/api-errors'
import { dbError } from '@/lib/invoicing/api-guard'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/projects/[id]/documents — dokumenty z „Moich dokumentów” przypięte do projektu (np. z „Projekt z maila”):
 * zapytania, kosztorysy, rysunki, harmonogramy. Wymaga uprawnienia „Dokumenty” i modułu Projekty.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('projects', id, { permission: 'documents', module: 'projects' })
  if (g.error) return g.error
  if (!g.companyId) return apiError(404, 'project_not_found')
  const db = createServiceRoleClient()
  let q = db
    .from('documents')
    .select('id, file_name, original_file_name, description, file_url, mime_type, file_size, created_at, uploaded_by')
    .eq('company_id', g.companyId)
    .eq('project_id', id)
    .order('created_at', { ascending: false })
    .limit(200)
  // Rola „Pracownik” widzi tylko swoje dokumenty (jak w Moich dokumentach)
  if (g.access.ownOnly) q = q.eq('uploaded_by', g.access.user.id)
  const { data, error } = await q
  if (error) return dbError(error.message)
  return NextResponse.json({ documents: data ?? [] })
}

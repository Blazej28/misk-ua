import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { jpkFileName } from '@/lib/jpk/jpk-service'

export const dynamic = 'force-dynamic'

async function load(request: NextRequest, id: string, write = false) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  // Usunięcie pliku JPK: uprawnienie „finance” i prawo zapisu (A-M2, przegląd 15.12)
  const g = write
    ? await guardCompany(companyId, 'finance', 'finance', undefined, true)
    : await guardCompany(companyId, undefined, 'finance')
  if (g.error) return { error: g.error }
  const { data, error } = await createServiceRoleClient()
    .from('jpk_files')
    .select('id, variant, year, month, purpose, xml')
    .eq('id', id)
    .eq('company_id', companyId!)
    .maybeSingle()
  if (error) return { error: dbError(error.message) }
  if (!data) return { error: apiError(404, 'file_not_found') }
  return { data, companyId: companyId! }
}

/** GET /api/invoicing/jpk/files/[id]?company_id — pobranie XML. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await load(request, (await params).id)
  if (r.error) return r.error
  const f = r.data!
  return new NextResponse(f.xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Disposition': `attachment; filename="${jpkFileName(f.variant, f.year, f.month, f.purpose)}"`,
    },
  })
}

/** DELETE /api/invoicing/jpk/files/[id]?company_id */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await load(request, (await params).id, true)
  if (r.error) return r.error
  const { error } = await createServiceRoleClient()
    .from('jpk_files')
    .delete()
    .eq('id', r.data!.id)
    .eq('company_id', r.companyId!)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

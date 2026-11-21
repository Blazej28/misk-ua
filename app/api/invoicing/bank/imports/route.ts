import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/bank/imports?company_id — wgrane wyciągi bankowe firmy (do listy w „Moje dokumenty”). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'finance')
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('bank_imports')
    .select('id, file_name, format, date_from, date_to, total_count, new_count, matched_count, account_number, created_at')
    .eq('company_id', companyId!)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) return dbError(error.message)
  return NextResponse.json({ imports: data ?? [] })
}

import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { bankVisibility } from '@/lib/bank/accountant-visibility'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/bank/imports?company_id — wgrane wyciągi bankowe firmy (do listy w „Moje dokumenty”). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'bank')
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('bank_imports')
    .select(
      'id, bank_account_id, file_name, format, date_from, date_to, total_count, new_count, matched_count, account_number, created_at',
    )
    .eq('company_id', companyId!)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) return dbError(error.message)
  // Księgowa: tylko wyciągi z rachunków udostępnionych przez właściciela
  const vis = await bankVisibility(companyId!, g.access)
  return NextResponse.json({ imports: (data ?? []).filter(i => vis.sees(i.bank_account_id)) })
}

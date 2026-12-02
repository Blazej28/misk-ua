import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import type { TenderAttachment } from '@/lib/tenders/attachments'

export const dynamic = 'force-dynamic'

/** GET /api/tenders/by-offer?company_id=…&offer_id=… — przetarg, z którego powstała oferta, z plikami firmy (karta w edycji oferty). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  const offerId = sp.get('offer_id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(offerId)) return NextResponse.json({ tender: null })
  const db = createServiceRoleClient()
  const { data: mark } = await db.from('public_tender_marks').select('tender_id, files').eq('company_id', companyId!).eq('offer_id', offerId).limit(1).maybeSingle()
  if (!mark) return NextResponse.json({ tender: null })
  const { data: tender } = await db
    .from('public_tenders')
    .select('id, source, source_id, title, buyer_name, deadline_at, notice_url, procedure_url, submission_url')
    .eq('id', mark.tender_id)
    .maybeSingle()
  return NextResponse.json({ tender, files: (mark.files ?? []) as TenderAttachment[] })
}

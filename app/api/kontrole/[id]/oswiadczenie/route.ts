import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { inspectionItems, zipSafe } from '@/lib/inspections/core'
import { getInspection, templateOf } from '@/lib/inspections/store'
import { statementPdf } from '@/lib/inspections/export'
import { IS, ITEMS } from '@/lib/inspections/texts'

export const dynamic = 'force-dynamic'

/** GET /api/kontrole/[id]/oswiadczenie?item=<klucz> – wzór oświadczenia do podpisu (PDF) z danymi firmy i okresem. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = createServiceRoleClient()
  const row = await getInspection(db, id)
  if (!row) return jsonError(404, IS.notFound)
  const g = await requireCompanyAccess(row.company_id, { view: 'documents' })
  if (g.error) return g.error
  const key = request.nextUrl.searchParams.get('item') ?? ''
  const item = inspectionItems(templateOf(row.kind), ITEMS, row.extra_items).find(i => i.key === key && i.statement)
  if (!item) return jsonError(404, IS.notFound)
  const pdf = await statementPdf(db, row, item.key, item.label)
  const name = zipSafe(IS.statementFile(item.label), 120)
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'no-store',
    },
  })
}

import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'
import { getInspection } from '@/lib/inspections/store'
import { exportInspectionZip } from '@/lib/inspections/export'
import { IS } from '@/lib/inspections/texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** POST /api/kontrole/[id]/paczka – buduje paczkę ZIP kontroli i zwraca adres pliku (prywatny, /api/files/…). */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = createServiceRoleClient()
  const row = await getInspection(db, id)
  if (!row) return jsonError(404, IS.notFound)
  const g = await requireCompanyAccess(row.company_id, { view: 'documents' })
  if (g.error) return g.error
  try {
    const r = await exportInspectionZip(db, row)
    return NextResponse.json(r)
  } catch (e) {
    console.error('[kontrole] paczka:', (e as Error).message)
    return jsonError(500, safeErrorText((e as Error).message))
  }
}

import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { parsePeriod } from '@/lib/hr/attendance/calendar'
import { ATTENDANCE_FILE_MAX, ATTENDANCE_FILE_TYPES, readAttendanceFile } from '@/lib/hr/attendance/photo'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** Zdjęcie lub PDF listy obecności → godziny dzień po dniu dla osób z kartoteki (do sprawdzenia przed wydrukiem). */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  if (!form) return apiError(400, 'file_missing')
  const companyId = String(form.get('company_id') ?? '')
  const auth = await requireHrAccess(companyId, { write: false })
  if (auth.error) return auth.error
  const period = String(form.get('period') ?? '')
  if (!parsePeriod(period)) return apiError(400, 'invalid_month')
  const file = form.get('file')
  if (!(file instanceof Blob) || !file.size) return jsonError(400, 'Wybierz zdjęcie albo PDF listy obecności')
  if (!ATTENDANCE_FILE_TYPES.includes(file.type)) return jsonError(400, 'Wgraj zdjęcie (JPG, PNG) albo PDF')
  if (file.size > ATTENDANCE_FILE_MAX) return apiError(400, 'file_max_4mb')
  const supabase = createServiceRoleClient()
  const { data: workers } = await supabase
    .from('attendance_workers')
    .select('id, first_name, last_name, default_hours')
    .eq('company_id', companyId)
    .eq('active', true)
    .not('contract_type', 'in', '(b2b,task_order)') // dzieło i B2B nie mają godzin
  if (!workers?.length) return jsonError(400, 'Najpierw dodaj osoby do kartoteki')
  const result = await readAttendanceFile({
    bytes: new Uint8Array(await file.arrayBuffer()),
    mime: file.type,
    period,
    workers,
    companyId,
  })
  if (!result.ok) return jsonError(422, result.note)
  return NextResponse.json(result)
}

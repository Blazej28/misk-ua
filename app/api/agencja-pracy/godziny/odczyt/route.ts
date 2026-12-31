import { NextRequest, NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { parsePeriod } from '@/lib/hr/attendance/calendar'
import { ATTENDANCE_FILE_MAX, ATTENDANCE_FILE_TYPES, readAttendanceFile } from '@/lib/hr/attendance/photo'
import { orderWorkers } from '@/lib/work-agency/hours-server'
import { guardAgency } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** Zdjęcie albo PDF listy godzin od firmy → godziny dzień po dniu do sprawdzenia; niczego nie zapisuje. */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  if (!form) return jsonError(400, 'Wybierz plik.')
  const companyId = String(form.get('company_id') ?? '') || null
  const g = await guardAgency(companyId, null, true, ['foreman'])
  if (g.error) return g.error
  const period = String(form.get('period') ?? '')
  if (!parsePeriod(period)) return jsonError(400, 'Wybierz miesiąc.')
  const file = form.get('file')
  if (!(file instanceof Blob) || !file.size || !ATTENDANCE_FILE_TYPES.includes(file.type))
    return jsonError(400, 'Wgraj zdjęcie (JPG, PNG) albo PDF.')
  if (file.size > ATTENDANCE_FILE_MAX) return jsonError(400, 'Plik może mieć najwyżej 4 MB.')
  const workers = await orderWorkers(g.companyId, g.agencies, form.get('order_id'), period, g.access)
  if (!workers.length) return jsonError(400, 'Najpierw skieruj ludzi na to stanowisko.')
  const r = await readAttendanceFile({
    bytes: new Uint8Array(await file.arrayBuffer()),
    mime: file.type,
    period,
    workers,
    companyId: companyId!,
  })
  return r.ok ? NextResponse.json(r) : jsonError(422, r.note)
}

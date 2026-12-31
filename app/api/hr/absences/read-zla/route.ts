import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { ZLA_FILE_MAX, ZLA_FILE_TYPES, readZla } from '@/lib/hr/zla-photo'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Zdjęcie lub PDF zwolnienia e-ZLA → daty, numer, kod literowy i dopasowany pracownik (do sprawdzenia przed zapisem). */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  if (!form) return apiError(400, 'file_missing')
  const companyId = String(form.get('company_id') ?? '')
  const auth = await requireHrAccess(companyId, { write: false })
  if (auth.error) return auth.error
  const file = form.get('file')
  if (!(file instanceof Blob) || !file.size) return jsonError(400, 'Wybierz zdjęcie albo PDF zwolnienia')
  if (!ZLA_FILE_TYPES.includes(file.type)) return jsonError(400, 'Wgraj zdjęcie (JPG, PNG) albo PDF')
  if (file.size > ZLA_FILE_MAX) return apiError(400, 'file_max_4mb')
  const data = await readZla({ bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, companyId })
  if (!data)
    return jsonError(422, 'Nie udało się odczytać zwolnienia. Zrób wyraźniejsze zdjęcie albo wpisz dane ręcznie.')
  const supabase = createServiceRoleClient()
  const { data: emps } = await supabase
    .from('employees')
    .select('id, first_name, last_name, pesel')
    .eq('company_id', companyId)
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
  const match =
    (data.pesel && (emps ?? []).find(e => (e.pesel ?? '').replace(/\D/g, '') === data.pesel)) ||
    (data.name &&
      (emps ?? []).find(e => {
        const n = norm(data.name!)
        return n === norm(`${e.last_name} ${e.first_name}`) || n === norm(`${e.first_name} ${e.last_name}`)
      })) ||
    null
  return NextResponse.json({ ...data, employee_id: match ? match.id : null })
}

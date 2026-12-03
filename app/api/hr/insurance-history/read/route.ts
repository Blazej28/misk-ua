import { NextRequest, NextResponse } from 'next/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { HISTORY_FILE_MAX, HISTORY_FILE_TYPES, readInsuranceHistory } from '@/lib/hr/insurance-history'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Wydruk z eZUS albo świadectwo pracy → okresy ubezpieczenia do sprawdzenia przed zapisem (plik nie jest zapisywany). */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  if (!form) return jsonError(400, 'Brak pliku')
  const companyId = String(form.get('company_id') ?? '')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const file = form.get('file')
  if (!(file instanceof Blob) || !file.size) return jsonError(400, 'Wybierz PDF albo zdjęcie')
  if (!HISTORY_FILE_TYPES.includes(file.type)) return jsonError(400, 'Wgraj PDF albo zdjęcie (JPG, PNG)')
  if (file.size > HISTORY_FILE_MAX) return jsonError(400, 'Plik może mieć najwyżej 4 MB')
  const periods = await readInsuranceHistory({ bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, companyId })
  if (!periods) return jsonError(422, 'Nie udało się odczytać okresów. Wpisz je ręcznie.')
  return NextResponse.json({ periods })
}

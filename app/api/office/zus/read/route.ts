import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireAccountantPanel } from '@/lib/auth/company-access'
import { inScope } from '@/lib/office/server'
import { ZUS_FILE_MAX, ZUS_FILE_TYPES, readZusBalanceFile } from '@/lib/zus/balance-ai'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** Wydruk lub zrzut „stanu rozliczeń” z eZUS → saldo do sprawdzenia (nic nie zapisuje, plik nie jest przechowywany). */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const form = await request.formData().catch(() => null)
  if (!form) return jsonError(400, 'Brak pliku')
  const companyId = String(form.get('company_id') ?? '')
  if (!inScope(u.scope, companyId)) return jsonError(403, 'Brak dostępu do firmy')
  const file = form.get('file')
  if (!(file instanceof Blob) || !file.size) return jsonError(400, 'Wybierz PDF albo zdjęcie z eZUS')
  if (!ZUS_FILE_TYPES.includes(file.type)) return jsonError(400, 'Wgraj PDF albo zdjęcie (JPG, PNG)')
  if (file.size > ZUS_FILE_MAX) return jsonError(400, 'Plik może mieć najwyżej 4 MB')
  const read = await readZusBalanceFile({ bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, companyId })
  if (!read.ok) return jsonError(422, read.note)
  return NextResponse.json(read)
}

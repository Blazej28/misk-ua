import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { readRegistrationDocument } from '@/lib/vehicles/registration-doc'

export const maxDuration = 90

/** POST /api/vehicles/read-registration (multipart: company_id, file — można kilka) — odczyt dowodu rejestracyjnego do formularza auta. Nic nie zapisuje. */
export async function POST(request: NextRequest) {
  const fd = await request.formData().catch(() => null)
  const companyId = typeof fd?.get('company_id') === 'string' ? String(fd!.get('company_id')) : null
  const g = await requireCompanyAccess(companyId, { permission: 'documents', module: 'vehicles', write: false })
  if (g.error) return g.error
  const files = (fd?.getAll('file') ?? []).filter((f): f is File => f instanceof File && f.size > 0)
  if (files.length === 0) return NextResponse.json({ error: 'Wybierz zdjęcie dowodu' }, { status: 400 })
  const parts = await Promise.all(
    files.slice(0, 4).map(async f => ({ bytes: new Uint8Array(await f.arrayBuffer()), mime: f.type })),
  )
  const { reading, error } = await readRegistrationDocument(parts, companyId)
  if (!reading) return NextResponse.json({ error: error ?? 'Nie odczytano dowodu' }, { status: 422 })
  return NextResponse.json({ reading })
}

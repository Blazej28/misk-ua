import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { VEHICLE_FILE_TYPES } from '@/lib/vehicles/ai'
import { recordRefuel, type FuelFile } from '@/lib/vehicles/service'
import { safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

// Odczyt AI zdjęć trwa kilka–kilkanaście sekund
export const maxDuration = 90
const MAX = 15 * 1024 * 1024

/**
 * POST /api/vehicles/refuel (multipart) — tankowanie z aplikacji, tak samo jak z WhatsAppa:
 * companyId, vehicleId (opcjonalnie; bez niego AI dopasuje auto), odometer (zdjęcie licznika), receipt (paragon / faktura),
 * opcjonalne poprawki: odometerKm, liters, amount, date, fullTank (0/1), notes.
 */
export async function POST(request: NextRequest) {
  const fd = await request.formData().catch(() => null)
  if (!fd) return NextResponse.json({ error: 'Złe dane formularza' }, { status: 400 })
  const companyId = (fd.get('companyId') as string | null) ?? null
  const g = await requireCompanyAccess(companyId, { permission: 'documents', module: 'vehicles', write: true })
  if (g.error) return g.error

  const files: FuelFile[] = []
  const stamp = Date.now()
  const ym = todayInCountry().slice(0, 7).replace('-', '/')
  for (const role of ['odometer', 'receipt'] as const) {
    const f = fd.get(role)
    if (!(f instanceof File) || f.size === 0) continue
    if (f.size > MAX) return NextResponse.json({ error: 'Plik jest za duży (maks. 15 MB)' }, { status: 400 })
    if (!VEHICLE_FILE_TYPES.includes(f.type))
      return NextResponse.json({ error: 'Dodaj zdjęcie (JPG, PNG, WEBP) albo PDF' }, { status: 400 })
    const safe = f.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80) || `${role}.jpg`
    const bytes = new Uint8Array(await f.arrayBuffer())
    const blob = await putPrivateFile(
      `documents/${companyId}/vehicles/${ym}/${stamp}-${role}-${safe}`,
      Buffer.from(bytes),
      f.type,
    )
    files.push({ bytes, mime: f.type, name: f.name, url: blob.url, role })
  }

  const num = (k: string) => {
    const v = fd.get(k)
    if (typeof v !== 'string' || !v.trim()) return null
    const n = Number(v.replace(/\s/g, '').replace(',', '.'))
    return Number.isFinite(n) && n >= 0 ? n : null
  }
  const date = fd.get('date')
  const manual = {
    odometer: num('odometerKm') !== null ? Math.round(num('odometerKm')!) : null,
    liters: num('liters'),
    amount: num('amount'),
    date: typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    fullTank: fd.get('fullTank') !== '0',
    notes: typeof fd.get('notes') === 'string' ? String(fd.get('notes')).slice(0, 2000) || null : null,
  }
  if (files.length === 0 && manual.odometer === null) {
    return NextResponse.json({ error: 'Dodaj zdjęcie licznika lub paragonu albo wpisz przebieg' }, { status: 400 })
  }
  const vehicleId = (fd.get('vehicleId') as string | null) || null

  try {
    const r = await recordRefuel({
      companyId: companyId!,
      userId: g.access.user.id,
      source: 'upload',
      files,
      vehicleId,
      manual,
    })
    return NextResponse.json({
      event: r.event,
      vehicle: r.vehicle ? { id: r.vehicle.id, registration: r.vehicle.registration } : null,
      reading: r.reading,
      per100: r.per100,
      message: r.message,
    })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 400 })
  }
}

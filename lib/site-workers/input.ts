import { normalizePhone } from '@/lib/phone'
import { isWorkerKind } from './core'

/** Pola pracownika z formularza (tylko znane, oczyszczone). Zwraca błąd do pokazania albo pola. */
export function workerFields(body: Record<string, unknown>, partial = false): { error: string } | { fields: Record<string, unknown> } {
  const f: Record<string, unknown> = {}
  if (!partial || 'name' in body) {
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : ''
    if (!name) return { error: 'Podaj imię i nazwisko (albo nazwę firmy podwykonawcy)' }
    f.name = name
  }
  if (!partial || 'phone' in body) {
    const phone = normalizePhone(body.phone)
    if (!phone) return { error: 'Podaj poprawny numer telefonu (WhatsApp), np. 600 100 200 albo +380 67 555 1212' }
    f.phone = phone
  }
  if (!partial || 'kind' in body) {
    if (!isWorkerKind(body.kind ?? 'employee')) return { error: 'Nieznany rodzaj pracownika' }
    f.kind = body.kind ?? 'employee'
  }
  if ('hourly_rate' in body) {
    const raw = body.hourly_rate
    if (raw === null || raw === '' || raw === undefined) f.hourly_rate = null
    else {
      const v = Number(String(raw).replace(',', '.'))
      if (!Number.isFinite(v) || v < 0 || v > 10000) return { error: 'Stawka godzinowa musi być liczbą' }
      f.hourly_rate = Math.round(v * 100) / 100
    }
  }
  if ('note' in body) f.note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 1000) : null
  if ('employee_id' in body) f.employee_id = typeof body.employee_id === 'string' && /^[0-9a-f-]{36}$/i.test(body.employee_id) ? body.employee_id : null
  return { fields: f }
}

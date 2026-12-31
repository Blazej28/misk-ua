import { cleanOfferVehicle, type OfferVehicle } from './offers'

/**
 * Protokół odbioru auta po zakończeniu prac (myjnia, detailing, oklejanie): tabela work_protocols.
 * Zwykle powstaje z oferty (klient, auto i prace przepisane z oferty), ma zdjęcia przed i po.
 */
export interface ProtocolWork {
  name: string
  done: boolean
  note?: string | null
}

export interface ProtocolPhoto {
  url: string
  label?: string | null
  stage: 'before' | 'after'
}

export type ProtocolStatus = 'draft' | 'done'

export interface WorkProtocol {
  id: string
  company_id: string
  offer_id: string | null
  number: string
  status: ProtocolStatus
  work_date: string
  buyer_name: string | null
  buyer_phone: string | null
  buyer_email: string | null
  vehicle: OfferVehicle | null
  works: ProtocolWork[]
  photos: ProtocolPhoto[]
  notes: string | null
  handed_over_to: string | null
  created_at: string
  updated_at: string
}

export const PROTOCOL_STATUS_LABEL: Record<ProtocolStatus, string> = { draft: 'W trakcie', done: 'Auto wydane' }
export const PHOTO_STAGE_LABEL: Record<ProtocolPhoto['stage'], string> = {
  before: 'Przed pracami',
  after: 'Po pracach',
}

export const MAX_PROTOCOL_PHOTOS = 24

/** Numer protokołu: PO/3/2026 */
export const protocolNumber = (seq: number, year: number) => `PO/${seq}/${year}`

const str = (v: unknown, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Pola protokołu z body żądania (tylko podane pola). */
export function protocolFieldsFromBody(body: Record<string, unknown>): Record<string, unknown> | { error: string } {
  const row: Record<string, unknown> = {}
  for (const k of ['buyer_name', 'buyer_phone', 'buyer_email', 'handed_over_to'] as const)
    if (k in body) row[k] = str(body[k], 200)
  if ('notes' in body) row.notes = str(body.notes, 5000)
  if ('work_date' in body) {
    if (typeof body.work_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.work_date))
      return { error: 'Podaj datę protokołu' }
    row.work_date = body.work_date
  }
  if ('status' in body) {
    if (body.status !== 'draft' && body.status !== 'done') return { error: 'Nieznany status protokołu' }
    row.status = body.status
  }
  if ('vehicle' in body) {
    const v = cleanOfferVehicle(body.vehicle)
    if (v && 'error' in v) return v
    row.vehicle = v
  }
  if ('works' in body) {
    if (!Array.isArray(body.works)) return { error: 'Nieprawidłowa lista prac' }
    row.works = body.works
      .slice(0, 100)
      .map(w => (w ?? {}) as Record<string, unknown>)
      .filter(w => str(w.name))
      .map(w => ({ name: str(w.name, 300)!, done: w.done === true, note: str(w.note, 500) }))
  }
  if ('photos' in body) {
    if (!Array.isArray(body.photos)) return { error: 'Nieprawidłowa lista zdjęć' }
    // Zdjęcia tylko z plików aplikacji albo przykładowe zdjęcia demo
    row.photos = body.photos
      .slice(0, MAX_PROTOCOL_PHOTOS)
      .map(p => (p ?? {}) as Record<string, unknown>)
      .filter(
        p =>
          typeof p.url === 'string' &&
          (/^\/api\/files\/documents\//.test(p.url) || /^\/demo\/[a-z0-9-]+\.(svg|jpg|png)$/.test(p.url)),
      )
      .map(p => ({ url: p.url as string, label: str(p.label, 120), stage: p.stage === 'before' ? 'before' : 'after' }))
  }
  return row
}

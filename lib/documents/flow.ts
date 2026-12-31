/**
 * Przepływ dokumentów klient → księgowa (BUG-004): jeden zestaw statusów dla dokumentów z panelu WWW,
 * WhatsApp, e-maila (tabela documents) i faktur zakupu z KSeF (tabela ksef_imported_invoices).
 *
 * Status dokumentu z documents jest zapisany w documents.status. Gdy dokument jest powiązany z fakturą
 * z KSeF (documents.ksef_invoice_id), liczy się status faktury (review_status + księgowanie) – wtedy
 * oba widoki zawsze pokazują to samo (synchronizacja), a zmiana statusu zapisuje się w fakturze.
 * Ten plik nie ma importów serwera – używają go też ekrany i testy.
 */

export const FLOW_STATUSES = ['received', 'to_verify', 'to_clarify', 'approved', 'booked', 'rejected'] as const
export type FlowStatus = (typeof FLOW_STATUSES)[number]

/** Statusy, przy których dokument czeka na kogoś (księgową albo klienta). */
export const OPEN_FLOW_STATUSES: readonly FlowStatus[] = ['received', 'to_verify', 'to_clarify']

export type FlowSource = 'upload' | 'whatsapp' | 'email' | 'ksef' | 'other'

export const isFlowStatus = (s: unknown): s is FlowStatus =>
  typeof s === 'string' && (FLOW_STATUSES as readonly string[]).includes(s)

/** Stare wartości documents.status (sprzed BUG-004) → nowy status. */
const LEGACY_DOC_STATUS: Record<string, FlowStatus> = {
  received: 'received',
  ai_processing: 'received',
  ai_recognized: 'received',
  unreadable: 'to_verify',
  needs_description: 'to_verify',
  needs_approval: 'to_verify',
  processed: 'approved',
}

export interface KsefFlowFields {
  review_status?: string | null
  booking_type?: string | null
  photo_review_status?: string | null
  /** Zaksięgowano (w PL razem z booking_type; w SK / UA ręcznie w „Wszystkie dokumenty”). */
  booked_at?: string | null
}

/** Status faktury z KSeF: księgowanie wygrywa, potem decyzja z przeglądu faktury. */
export function ksefFlowStatus(inv: KsefFlowFields): FlowStatus {
  if (inv.review_status === 'rejected') return 'rejected'
  if ((inv.booking_type && inv.booking_type !== 'none') || inv.booked_at) return 'booked'
  switch (inv.review_status) {
    case 'accepted':
      return 'approved'
    case 'to_clarify':
      return 'to_clarify'
    default:
      // Zakup ze zdjęcia z odczytem AI do sprawdzenia
      return inv.photo_review_status === 'pending' ? 'to_verify' : 'received'
  }
}

export interface DocFlowFields {
  status?: string | null
  verification_status?: string | null
  ksef_invoice_id?: string | null
}

/** Status dokumentu z documents (z fakturą z KSeF, jeśli jest powiązana). */
export function docFlowStatus(doc: DocFlowFields, ksef?: KsefFlowFields | null): FlowStatus {
  // Odrzucony przez klienta / księgową zostaje odrzucony niezależnie od faktury
  if (doc.status === 'rejected') return 'rejected'
  if (doc.ksef_invoice_id && ksef) return ksefFlowStatus(ksef)
  const s = isFlowStatus(doc.status) ? doc.status : (LEGACY_DOC_STATUS[String(doc.status ?? '')] ?? 'received')
  // AI nie jest pewne, czy dokument dotyczy firmy → do weryfikacji
  if (s === 'received' && doc.verification_status === 'to_verify') return 'to_verify'
  return s
}

/** Nowy status → review_status faktury z KSeF (null = tego statusu nie ustawia się w fakturze ręcznie). */
export function ksefReviewFor(status: FlowStatus): string | null {
  switch (status) {
    case 'received':
    case 'to_verify':
      return 'new'
    case 'to_clarify':
      return 'to_clarify'
    case 'approved':
      return 'accepted'
    case 'rejected':
      return 'rejected'
    case 'booked':
      return null
  }
}

/** Źródło dokumentu z documents.source. */
export function flowSourceOf(source: string | null | undefined): FlowSource {
  if (source === 'whatsapp' || source === 'email') return source
  if (source === 'ksef') return 'ksef'
  if (!source || source === 'upload' || source === 'web') return 'upload'
  return 'other'
}

const ACCOUNTANT_ROLES = ['accountant', 'accountant_admin']

/** Czy osoba jest księgową firmy (albo superadminem) – może przeglądać i zmieniać wszystkie statusy. */
export function isFlowReviewer(role: string | null | undefined, isSuperAdmin: boolean): boolean {
  return isSuperAdmin || ACCOUNTANT_ROLES.includes(String(role ?? ''))
}

/**
 * Czy wolno ustawić status. Księgowa (i superadmin): każdy. Klient: tylko odpowiedź na „Wymaga wyjaśnienia”
 * (wraca do weryfikacji z wyjaśnieniem) i odrzucenie / przywrócenie własnego dokumentu (jak dotąd „Odrzuć”).
 */
export function canSetFlowStatus(opts: {
  reviewer: boolean
  current: FlowStatus
  next: FlowStatus
  kind: 'document' | 'ksef'
  /** Wersja bez księgowania faktur na karcie (SK / UA): „Zaksięgowany” przy fakturze ustawia księgowa ręcznie. */
  manualKsefBooking?: boolean
}): { ok: true } | { ok: false; reason: 'only_accountant' | 'booked_in_books' | 'same' } {
  const { reviewer, current, next, kind, manualKsefBooking } = opts
  if (current === next) return { ok: false, reason: 'same' }
  // Fakturę z KSeF księguje się na jej karcie (KPiR, kategoria) – status „Zaksięgowany” wynika z księgowania
  if (kind === 'ksef' && !manualKsefBooking && (next === 'booked' || current === 'booked'))
    return { ok: false, reason: 'booked_in_books' }
  if (reviewer) return { ok: true }
  if (current === 'to_clarify' && next === 'to_verify') return { ok: true }
  if (kind === 'document' && (next === 'rejected' || (current === 'rejected' && next === 'received')))
    return { ok: true }
  return { ok: false, reason: 'only_accountant' }
}

/** Liczniki statusów do zakładek. */
export function countByStatus(
  items: { status: FlowStatus }[],
): Record<FlowStatus, number> & { open: number; all: number } {
  const c = Object.fromEntries(FLOW_STATUSES.map(s => [s, 0])) as Record<FlowStatus, number>
  for (const i of items) c[i.status]++
  return { ...c, open: OPEN_FLOW_STATUSES.reduce((a, s) => a + c[s], 0), all: items.length }
}

/** Element listy „Wszystkie dokumenty”. */
export interface FlowItem {
  kind: 'document' | 'ksef'
  id: string
  company_id: string
  company_name: string | null
  name: string
  document_type: string | null
  source: FlowSource
  status: FlowStatus
  status_note: string | null
  status_changed_at: string | null
  amount: number | null
  currency: string | null
  doc_date: string | null
  created_at: string
  file_url: string | null
  mime_type: string | null
  /** Faktura z KSeF powiązana z dokumentem (status idzie z faktury). */
  ksef_invoice_id: string | null
}

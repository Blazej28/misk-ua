import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { outsideKsef } from '@/lib/invoicing/misk-delivery-core'
import { MD_T } from '@/lib/invoicing/misk-delivery-texts'
import { noFormula } from '@/lib/security/csv-safe'
/**
 * „Historia do kontroli”: kto i kiedy dodał, sprawdził, zaksięgował, wystawił, wysłał do KSeF i oznaczył jako zapłacony
 * każdy dokument z okresu. Składane z dat i osób zapisanych przy fakturach (bez osobnego dziennika zdarzeń).
 */

export interface HistoryEvent {
  date: string // ISO lub YYYY-MM-DD
  doc_kind: 'Zakup' | 'Sprzedaż'
  doc_number: string
  issue_date: string | null
  counterparty: string
  gross: number
  currency: string
  ksef_number: string | null
  action: string
  who: string
}

type Row = Record<string, unknown>
const s = (v: unknown) => (v == null ? '' : String(v))
const n = (v: unknown) => Number(v ?? 0) || 0

const REVIEW_LABEL: Record<string, string> = {
  accepted: 'Zaakceptowana',
  to_clarify: 'Do wyjaśnienia',
  rejected: 'Odrzucona',
  hidden: 'Ukryta',
  new: 'Nowa',
}
const BOOKING_LABEL: Record<string, string> = { cost: 'koszt', revenue: 'przychód' }

export function purchaseEvents(r: Row, name: (id: unknown) => string): HistoryEvent[] {
  const base = {
    doc_kind: (r.subject_type === 'Subject1' ? 'Sprzedaż' : 'Zakup') as HistoryEvent['doc_kind'],
    doc_number: s(r.invoice_number) || s(r.ksef_number) || 'bez numeru',
    issue_date: (r.issue_date as string | null) ?? null,
    counterparty: s(r.subject_type === 'Subject1' ? r.buyer_name : r.seller_name),
    gross: n(r.gross_amount),
    currency: s(r.currency) || 'UAH',
    ksef_number: outsideKsef(r.origin as string | null) ? null : ((r.ksef_number as string | null) ?? null),
  }
  const out: HistoryEvent[] = []
  const added = (r.imported_at ?? r.created_at) as string | undefined
  if (added) {
    out.push({
      ...base,
      date: added,
      action:
        r.origin === 'photo' ? 'Dodana zdjęciem / mailem' : r.origin === 'misk' ? MD_T.historyAction : 'Pobrana z KSeF',
      who: r.submitted_by ? name(r.submitted_by) : r.origin === 'photo' ? '' : 'automatycznie',
    })
  }
  if (r.described_at) out.push({ ...base, date: s(r.described_at), action: 'Opisana', who: name(r.described_by) })
  if (r.reviewed_at && r.review_status && r.review_status !== 'new') {
    out.push({
      ...base,
      date: s(r.reviewed_at),
      action: `Status: ${REVIEW_LABEL[s(r.review_status)] ?? s(r.review_status)}`,
      who: name(r.reviewed_by),
    })
  }
  if (r.booked_at && r.booking_type && r.booking_type !== 'none') {
    const month = s(r.booking_date).slice(0, 7)
    out.push({
      ...base,
      date: s(r.booked_at),
      action: `Zaksięgowana jako ${BOOKING_LABEL[s(r.booking_type)] ?? s(r.booking_type)}${month ? ` w ${month.slice(5, 7)}.${month.slice(0, 4)}` : ''}`,
      who: name(r.booked_by),
    })
  }
  if (r.paid_at && r.payment_status === 'paid') out.push({ ...base, date: s(r.paid_at), action: 'Zapłacona', who: '' })
  return out
}

export function salesEvents(r: Row, name: (id: unknown) => string): HistoryEvent[] {
  const base = {
    doc_kind: 'Sprzedaż' as const,
    doc_number: s(r.number) || 'szkic',
    issue_date: (r.issue_date as string | null) ?? null,
    counterparty: s(r.buyer_name),
    gross: n(r.gross_total),
    currency: s(r.currency) || 'UAH',
    ksef_number: (r.ksef_number as string | null) ?? null,
  }
  const out: HistoryEvent[] = []
  if (r.created_at)
    out.push({ ...base, date: s(r.created_at), action: 'Utworzona w aplikacji', who: name(r.created_by) })
  if (r.status === 'issued' || r.status === 'cancelled') {
    out.push({
      ...base,
      date: s(r.issued_at ?? r.issue_date),
      action: 'Wystawiona',
      who: r.issued_by === 'recurring' ? 'faktura cykliczna' : name(r.issued_by),
    })
  }
  if (r.ksef_sent_at) out.push({ ...base, date: s(r.ksef_sent_at), action: 'Wysłana do KSeF', who: '' })
  if (r.ksef_accepted_at) out.push({ ...base, date: s(r.ksef_accepted_at), action: 'Przyjęta w KSeF', who: '' })
  if (r.status === 'cancelled') out.push({ ...base, date: s(r.updated_at), action: 'Anulowana', who: '' })
  if (r.paid_at && r.payment_status === 'paid') out.push({ ...base, date: s(r.paid_at), action: 'Zapłacona', who: '' })
  return out
}

const fmtDate = (d: string) => (d.length > 10 ? new Date(d).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE }) : d)

export function historyCsv(events: HistoryEvent[]): string {
  const q = (v: unknown) => {
    const t = typeof v === 'number' ? String(v) : noFormula(String(v ?? ''))
    return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  const head = [
    'Data zdarzenia',
    'Zdarzenie',
    'Kto',
    'Rodzaj',
    'Numer dokumentu',
    'Data wystawienia',
    'Kontrahent',
    'Kwota brutto',
    'Waluta',
    'Nr KSeF',
  ]
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date) || a.doc_number.localeCompare(b.doc_number))
  const lines = sorted.map(e =>
    [
      fmtDate(e.date),
      e.action,
      e.who,
      e.doc_kind,
      e.doc_number,
      e.issue_date ?? '',
      e.counterparty,
      e.gross.toFixed(2).replace('.', ','),
      e.currency,
      e.ksef_number ?? '',
    ]
      .map(q)
      .join(';'),
  )
  return '﻿' + [head.map(q).join(';'), ...lines].join('\r\n')
}

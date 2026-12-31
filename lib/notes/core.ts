import { amountInWordsUa } from '@/lib/country/ua/words-uah'
/**
 * Noty księgowe (obciążeniowa i uznaniowa) – dokumenty poza VAT i poza KSeF.
 * Służą do obciążenia albo uznania kontrahenta kwotą, która nie jest sprzedażą opodatkowaną VAT:
 * kara umowna, odszkodowanie, zwrot kosztów (refaktura bez VAT), kaucja, uznanie reklamacji poza fakturą.
 * Nie zastępują faktury korygującej (zmiana ceny, rabat, zwrot towaru = korekta faktury w KSeF).
 */

export type NoteKind = 'debit' | 'credit'

export const NOTE_KINDS: Record<NoteKind, { label: string; title: string; prefix: string }> = {
  debit: { label: 'Nota obciążeniowa', title: 'NOTA OBCIĄŻENIOWA', prefix: 'NO' },
  credit: { label: 'Nota uznaniowa', title: 'NOTA UZNANIOWA', prefix: 'NU' },
}

export const NOTE_REASONS = [
  {
    key: 'penalty',
    label: 'Kara umowna',
    hint: 'np. za opóźnienie w dostawie lub wykonaniu prac – podaj umowę i paragraf',
  },
  { key: 'damages', label: 'Odszkodowanie', hint: 'naprawienie szkody (np. uszkodzone mienie)' },
  {
    key: 'recharge',
    label: 'Zwrot kosztów (refaktura bez VAT)',
    hint: 'koszty poniesione za kontrahenta, które nie są usługą (np. opłaty, mandat, cło)',
  },
  { key: 'deposit', label: 'Kaucja / zabezpieczenie', hint: 'pobranie albo zwrot kaucji' },
  { key: 'interest', label: 'Odsetki', hint: 'odsetki za opóźnienie (szczegółowo: nota odsetkowa w Rozrachunkach)' },
  { key: 'claim', label: 'Uznanie reklamacji / roszczenia', hint: 'kwota uznana kontrahentowi poza fakturą' },
  { key: 'other', label: 'Inne', hint: 'opisz podstawę w tytule' },
] as const
export type NoteReason = (typeof NOTE_REASONS)[number]['key']

export interface NoteItem {
  description: string
  amount: number
}

export interface NoteInput {
  kind: NoteKind
  issue_date: string
  due_date?: string | null
  place?: string | null
  counterparty_name: string
  counterparty_nip?: string | null
  counterparty_address?: string | null
  counterparty_email?: string | null
  reason: NoteReason
  title: string
  items: NoteItem[]
  currency?: string
  related_document?: string | null
  bank_account?: string | null
  notes?: string | null
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const round2 = (n: number) => Math.round(n * 100) / 100

export const noteTotal = (items: NoteItem[]) => round2(items.reduce((s, i) => s + (Number(i.amount) || 0), 0))

/** Następny numer noty w roku: NO/7/2026 (osobne serie dla obciążeniowych i uznaniowych). */
export function nextNoteNumber(existing: string[], kind: NoteKind, year: number): string {
  const prefix = NOTE_KINDS[kind].prefix
  const re = new RegExp(`^${prefix}/(\\d+)/${year}$`)
  let max = 0
  for (const n of existing) {
    const m = re.exec(n.trim())
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `${prefix}/${max + 1}/${year}`
}

/** Porządkuje dane z formularza; zwraca błędy po polsku. */
export function cleanNote(
  raw: Record<string, unknown>,
): { note: NoteInput & { total: number } } | { errors: string[] } {
  const str = (v: unknown, n = 500) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
  const errors: string[] = []
  const kind = raw.kind === 'credit' ? 'credit' : 'debit'
  const issue_date = str(raw.issue_date, 10)
  if (!DATE.test(issue_date)) errors.push('Podaj datę wystawienia')
  const due = str(raw.due_date, 10)
  const reason = (NOTE_REASONS.find(r => r.key === raw.reason)?.key ?? 'other') as NoteReason
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .slice(0, 50)
    .map(i => ({
      description: str((i as Record<string, unknown>)?.description, 300),
      amount: round2(
        Number(
          String((i as Record<string, unknown>)?.amount ?? '')
            .replace(/\s/g, '')
            .replace(',', '.'),
        ) || 0,
      ),
    }))
    .filter(i => i.description || i.amount)
  if (!items.length) errors.push('Dodaj co najmniej jedną pozycję z kwotą')
  if (items.some(i => !i.description)) errors.push('Każda pozycja potrzebuje opisu')
  if (items.some(i => i.amount <= 0)) errors.push('Kwoty pozycji muszą być większe od zera')
  const counterparty_name = str(raw.counterparty_name, 300)
  if (!counterparty_name) errors.push('Podaj kontrahenta')
  const title = str(raw.title, 300)
  if (!title) errors.push('Podaj tytuł noty (za co)')
  const nip = str(raw.counterparty_nip, 20).replace(/[^0-9A-Za-z]/g, '')
  if (errors.length) return { errors }
  return {
    note: {
      kind,
      issue_date,
      due_date: DATE.test(due) ? due : null,
      place: str(raw.place, 100) || null,
      counterparty_name,
      counterparty_nip: nip || null,
      counterparty_address: str(raw.counterparty_address, 300) || null,
      counterparty_email: str(raw.counterparty_email, 200) || null,
      reason,
      title,
      items,
      currency: /^[A-Z]{3}$/.test(str(raw.currency, 3)) ? str(raw.currency, 3) : 'UAH',
      related_document: str(raw.related_document, 200) || null,
      bank_account: str(raw.bank_account, 60) || null,
      notes: str(raw.notes, 2000) || null,
      total: noteTotal(items),
    },
  }
}

/** Kwota słownie (złote i grosze), np. „sto dwadzieścia trzy złote 45/100”. */
export function amountInWords(value: number, currency = 'UAH'): string {
  return amountInWordsUa(round2(value), currency)
}

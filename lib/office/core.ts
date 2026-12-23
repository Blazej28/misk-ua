import { shiftMonth } from '@/lib/months'
import { accountingScope } from '@/lib/tax-forms'

/**
 * Panel biura: pozycje składek i podatków klientów (szablony), terminy, przypomnienia
 * i statusy tablicy klientów. Czyste funkcje, bez bazy (testy: tests/office-core.test.ts).
 */

export type ObligationType = 'ZUS' | 'ZUS_SPOLKA' | 'PIT4' | 'PPK' | 'VAT' | 'PIT' | 'CIT' | 'FEE' | 'OTHER'
export type Cycle = 'monthly' | 'quarterly'

/** Pozycje, które biuro może wysyłać klientom: nazwa jak w panelu, domyślny dzień terminu w następnym miesiącu. */
export const OBLIGATION_TYPES: { type: ObligationType; label: string; hint: string; day: number; account: 'zus' | 'tax' | 'office' }[] = [
  { type: 'ZUS', label: 'ЄСВ', hint: 'Єдиний соціальний внесок: за себе щокварталу, із зарплати щомісяця', day: 20, account: 'zus' },
  { type: 'ZUS_SPOLKA', label: 'ЄСВ учасників', hint: 'Внески учасників товариства', day: 20, account: 'zus' },
  { type: 'PIT4', label: 'ПДФО і ВЗ із зарплати', hint: 'Утримано із зарплати працівників, сплата в день виплати', day: 20, account: 'tax' },
  { type: 'PPK', label: 'Інші внески', hint: 'Додаткові внески за працівників', day: 20, account: 'office' },
  { type: 'VAT', label: 'ПДВ', hint: 'За декларацією з ПДВ', day: 30, account: 'tax' },
  { type: 'PIT', label: 'Єдиний податок / ПДФО', hint: 'Податок власника: 3 група до 50 днів після кварталу, перевірте дату', day: 20, account: 'tax' },
  { type: 'CIT', label: 'Податок на прибуток', hint: 'За рік або квартал, перевірте дату', day: 20, account: 'tax' },
  { type: 'FEE', label: 'Faktura za księgowość', hint: 'Opłata za usługi biura', day: 10, account: 'office' },
  { type: 'OTHER', label: 'Inne', hint: 'Inna płatność', day: 20, account: 'tax' },
]
export const OBLIGATION_LABEL: Record<string, string> = Object.fromEntries(OBLIGATION_TYPES.map(t => [t.type, t.label]))
export const OBLIGATION_TYPE_SET = new Set<string>(OBLIGATION_TYPES.map(t => t.type))

export interface Template {
  tax_type: string
  cycle: Cycle
  due_day: number
  account_number: string | null
  default_amount: number | null
  active: boolean
}

/** Czy pozycja z szablonu należy do okresu (kwartalna tylko w ostatnim miesiącu kwartału). */
export function templateApplies(t: Pick<Template, 'cycle' | 'active'>, period: string): boolean {
  if (!t.active) return false
  if (t.cycle === 'quarterly') return Number(period.slice(5, 7)) % 3 === 0
  return true
}

/** Termin pozycji za okres YYYY-MM: dzień w następnym miesiącu (31 w lutym = ostatni dzień lutego). */
export function dueDateFor(period: string, day: number): string {
  const next = shiftMonth(period, 1)
  const [y, m] = next.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${next}-${String(Math.min(Math.max(1, day), last)).padStart(2, '0')}`
}

/** Domyślne pozycje dla firmy bez szablonu, wg formy prawnej, opodatkowania, VAT i pracowników. */
export function suggestedTemplates(c: { legal_form?: string | null; tax_form?: string | null; vat_payer?: boolean | null; employees?: boolean }): ObligationType[] {
  const sc = accountingScope(c)
  const cit = sc.known && sc.cit
  const out: ObligationType[] = ['ZUS']
  if (c.employees) out.push('PIT4')
  if (c.vat_payer !== false) out.push('VAT')
  out.push(cit ? 'CIT' : 'PIT')
  out.push('FEE')
  return out
}

const DAY = 86_400_000
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / DAY)

export interface ObligationLite {
  amount: number
  paid_amount: number | null
  due_date: string | null
  sent_at: string | null
  status?: string | null
  client_paid_at?: string | null
  reminder_sent_at?: string | null
}

const unpaidLeft = (o: ObligationLite) => Math.round((Number(o.amount) - Number(o.paid_amount || 0)) * 100) / 100

/** Czy dziś wysłać przypomnienie: wysłane klientowi, niezapłacone, klient nie potwierdził zapłaty, X dni po terminie, jeszcze bez przypomnienia. */
export function reminderDue(o: ObligationLite, today: string, days: number | null | undefined): boolean {
  if (!days || days < 1) return false
  if (!o.sent_at || !o.due_date || o.reminder_sent_at || o.client_paid_at) return false
  if (o.status === 'paid' || unpaidLeft(o) <= 0.005) return false
  return daysBetween(o.due_date, today) >= days
}

/** Stan pozycji w panelu biura. */
export type CellState = 'none' | 'draft' | 'sent' | 'client_paid' | 'partial' | 'overdue' | 'paid' | 'todo' | 'in_progress' | 'done' | 'na'

export function obligationState(rows: ObligationLite[], today: string): CellState {
  if (!rows.length) return 'none'
  if (rows.some(r => !r.sent_at)) return 'draft'
  if (rows.every(r => r.status === 'paid' || unpaidLeft(r) <= 0.005)) return 'paid'
  if (rows.every(r => r.status === 'paid' || unpaidLeft(r) <= 0.005 || r.client_paid_at)) return 'client_paid'
  if (rows.some(r => r.due_date && r.due_date < today && unpaidLeft(r) > 0.005 && !r.client_paid_at)) return 'overdue'
  if (rows.some(r => Number(r.paid_amount || 0) > 0.005)) return 'partial'
  return 'sent'
}

export const STATE_LABEL: Record<CellState, string> = {
  none: 'brak',
  draft: 'szkic',
  sent: 'wysłane',
  client_paid: 'klient zapłacił',
  partial: 'częściowo',
  overdue: 'po terminie',
  paid: 'zapłacone',
  todo: 'do zrobienia',
  in_progress: 'w toku',
  done: 'gotowe',
  na: 'nie dotyczy',
}

/** Kolumny tablicy klientów. */
export type BoardKind = 'zus' | 'income' | 'vat' | 'upo' | 'annual' | 'docs'
export const BOARD_COLUMNS: { kind: BoardKind; label: string; hint: string }[] = [
  { kind: 'zus', label: 'ЄСВ', hint: 'ЄСВ за період: надіслано клієнту і сплачено' },
  { kind: 'income', label: 'Податок на дохід', hint: 'Єдиний податок, ПДФО або податок на прибуток' },
  { kind: 'vat', label: 'ПДВ', hint: 'Декларація з ПДВ за період' },
  { kind: 'upo', label: 'Квитанція', hint: 'Звітність подано і квитанцію отримано (позначте вручну після подання)' },
  { kind: 'annual', label: 'Roczne', hint: 'Zeznanie roczne za poprzedni rok' },
  { kind: 'docs', label: 'Komplet dokumentów', hint: 'Klient potwierdził komplet dokumentów za okres' },
]
export const BOARD_TYPES: Record<'zus' | 'income' | 'vat', string[]> = {
  zus: ['ZUS', 'ZUS_SPOLKA'],
  income: ['PIT', 'CIT', 'PIT4'],
  vat: ['VAT'],
}
export const MARK_STATES = ['todo', 'in_progress', 'done', 'na'] as const
export type MarkState = (typeof MARK_STATES)[number]

/** Okres ręcznego oznaczenia: roczne liczone za rok, reszta za miesiąc. */
export const markPeriod = (kind: BoardKind, month: string) => (kind === 'annual' ? String(Number(month.slice(0, 4)) - 1) : month)

/** Status kolumny UPO z wygenerowanego JPK (bez UPO = w toku, brak JPK = do zrobienia; bez VAT nie dotyczy). */
export function upoState(o: { vatPayer: boolean; jpkGenerated: boolean }): CellState {
  if (!o.vatPayer) return 'na'
  return o.jpkGenerated ? 'in_progress' : 'todo'
}

/** Status zeznania rocznego z tax_returns (draft, ready, sent, accepted). */
export function annualState(statuses: string[]): CellState {
  if (!statuses.length) return 'todo'
  if (statuses.every(s => s === 'sent' || s === 'accepted')) return 'done'
  return 'in_progress'
}

/** Status kompletu dokumentów z listy miesiąca. */
export function docsState(c: { client_confirmed_complete?: boolean | null } | null | undefined): CellState {
  if (!c) return 'none'
  return c.client_confirmed_complete ? 'done' : 'todo'
}

/** Czy stan oznacza „zrobione” (do filtra „tylko zaległe”). */
export const isDone = (s: CellState) => s === 'paid' || s === 'done' || s === 'na' || s === 'client_paid'
/** Czy stan wymaga uwagi (czerwony). */
export const isAlert = (s: CellState) => s === 'overdue'

/** Przypomnienie o dokumentach: raz w miesiącu, w ciągu 3 dni przed wybranym dniem (najpóźniej w ten dzień). */
export function documentsReminderDue(o: { day: number | null | undefined; sentMonth: string | null | undefined; today: string; confirmed: boolean }): boolean {
  if (!o.day) return false
  const thisMonth = o.today.slice(0, 7)
  if (o.sentMonth === thisMonth || o.confirmed) return false
  const d = Number(o.today.slice(8, 10))
  return d >= Math.max(1, o.day - 3) && d <= o.day
}

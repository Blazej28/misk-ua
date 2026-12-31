/**
 * „Listy płac od kadr” – podgląd gotowych list płac dla biura rachunkowego, gdy kadry prowadzi kto inny
 * (Dostępy firmy → „Kadry i księgowość” → „Tylko listy płac od kadrowej”). Czysta logika bez bazy.
 * Pokazujemy tylko to, co potrzebne do księgowania i zapłaty składek: kwoty z list płac, bez PESEL-i, adresów,
 * umów i dokumentów pracowników.
 */
import { round2 } from '@/lib/utils'
import { noFormula } from '@/lib/security/csv-safe'

/** Wersje robocze kadrowej nie trafiają do księgowej. */
export const PAYROLL_VIEW_HIDDEN_STATUSES = ['draft']

export const PAYROLL_STATUS_LABELS: Record<string, string> = {
  calculated: 'Policzona',
  ai_reviewed: 'Sprawdzona',
  sent_to_client: 'Wysłana do klienta',
  client_approved: 'Zatwierdzona przez klienta',
  approved_by_accountant: 'Zatwierdzona',
  paid: 'Wypłacona',
  booked: 'Zaksięgowana',
  archived: 'W archiwum',
}

export interface PayrollViewEntryRow {
  payroll_list_id: string
  employee_id: string
  contract_type: string | null
  gross_salary: number | string | null
  bonuses: number | string | null
  other_earnings: number | string | null
  zus_employee: number | string | null
  zus_employer: number | string | null
  zus_ppk: number | string | null
  health_insurance: number | string | null
  pit_tax: number | string | null
  net_salary: number | string | null
}

export interface PayrollViewEntry {
  name: string
  contract: string
  gross: number
  zusEmployee: number
  zusEmployer: number
  ppk: number
  health: number
  pit: number
  net: number
}

export interface PayrollViewTotals {
  gross: number
  zusEmployee: number
  zusEmployer: number
  ppk: number
  health: number
  pit: number
  net: number
  /** Do ZUS (DRA): składki pracownika, pracodawcy i zdrowotna (PPK idzie do instytucji PPK, nie do ZUS). */
  zusToPay: number
  /** Koszt pracodawcy: brutto + składki pracodawcy. */
  employerCost: number
}

const CONTRACT_LABELS: Record<string, string> = {
  employment_contract: 'umowa o pracę',
  civil_law: 'umowa zlecenia',
  task_order: 'umowa o dzieło',
  b2b: 'B2B',
}

const num = (v: number | string | null | undefined) => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

export function payrollViewEntry(r: PayrollViewEntryRow, names: Map<string, string>): PayrollViewEntry {
  return {
    name: names.get(r.employee_id) ?? 'Pracownik',
    contract: CONTRACT_LABELS[r.contract_type ?? ''] ?? r.contract_type ?? '',
    gross: round2(num(r.gross_salary) + num(r.bonuses) + num(r.other_earnings)),
    zusEmployee: round2(num(r.zus_employee)),
    zusEmployer: round2(num(r.zus_employer)),
    ppk: round2(num(r.zus_ppk)),
    health: round2(num(r.health_insurance)),
    pit: round2(num(r.pit_tax)),
    net: round2(num(r.net_salary)),
  }
}

export function payrollViewTotals(entries: PayrollViewEntry[]): PayrollViewTotals {
  const sum = (k: keyof Omit<PayrollViewEntry, 'name' | 'contract'>) => round2(entries.reduce((a, e) => a + e[k], 0))
  const t = {
    gross: sum('gross'),
    zusEmployee: sum('zusEmployee'),
    zusEmployer: sum('zusEmployer'),
    ppk: sum('ppk'),
    health: sum('health'),
    pit: sum('pit'),
    net: sum('net'),
  }
  return {
    ...t,
    zusToPay: round2(t.zusEmployee + t.zusEmployer + t.health),
    employerCost: round2(t.gross + t.zusEmployer),
  }
}

/** CSV (średnik, przecinek dziesiętny – otwiera się w polskim Excelu). */
export function payrollViewCsv(listName: string, entries: PayrollViewEntry[]): string {
  const f = (n: number) => n.toFixed(2).replace('.', ',')
  const q = (s: string) => `"${noFormula(s).replace(/"/g, '""')}"`
  const head = [
    'Lista',
    'Osoba',
    'Umowa',
    'Brutto',
    'ZUS pracownika',
    'ZUS pracodawcy',
    'PPK',
    'Zdrowotna',
    'Zaliczka PIT',
    'Do wypłaty',
  ]
  const rows = entries.map(e =>
    [
      q(listName),
      q(e.name),
      q(e.contract),
      f(e.gross),
      f(e.zusEmployee),
      f(e.zusEmployer),
      f(e.ppk),
      f(e.health),
      f(e.pit),
      f(e.net),
    ].join(';'),
  )
  const t = payrollViewTotals(entries)
  rows.push(
    [
      q(listName),
      q('RAZEM'),
      '""',
      f(t.gross),
      f(t.zusEmployee),
      f(t.zusEmployer),
      f(t.ppk),
      f(t.health),
      f(t.pit),
      f(t.net),
    ].join(';'),
  )
  return '\uFEFF' + [head.join(';'), ...rows].join('\r\n')
}

/** Statusy, z których listę można zaksięgować jednym kliknięciem (wersja robocza – nie; już zaksięgowana – nie). */
export const PAYROLL_BOOKABLE_STATUSES = [
  'calculated',
  'ai_reviewed',
  'sent_to_client',
  'client_approved',
  'approved_by_accountant',
  'paid',
]

export interface PayrollGlLine {
  account_number: string
  side: 'Wn' | 'Ma'
  amount: number
  description: string
  settlement_doc?: string | null
}

/**
 * Dekret listy płac do pełnej księgowości (dziennik PLA), z kwot list płac od kadr:
 *  - Wn 404 / Ma 231 – wynagrodzenia brutto,
 *  - Wn 231 / Ma 229 – ZUS pracownika i zdrowotna potrącone z wynagrodzeń,
 *  - Wn 231 / Ma 225 – zaliczki PIT (PIT-4),
 *  - Wn 231 / Ma 234 – PPK pracownika (do przekazania instytucji PPK),
 *  - Wn 405 / Ma 229 – składki ZUS pracodawcy.
 * Na 231 zostaje kwota do wypłaty, rozliczana potem wyciągiem bankowym. Zerowe kwoty pomijamy.
 */
export function payrollGlLines(t: PayrollViewTotals, listName: string): PayrollGlLine[] {
  const pairs: [string, string, number, string][] = [
    ['404', '231', t.gross, 'Wynagrodzenia brutto'],
    ['231', '229', round2(t.zusEmployee + t.health), 'Składki ZUS pracowników i zdrowotna'],
    ['231', '225', t.pit, 'Zaliczki na PIT pracowników (PIT-4)'],
    ['231', '234', t.ppk, 'PPK pracowników'],
    ['405', '229', t.zusEmployer, 'Składki ZUS pracodawcy'],
  ]
  const out: PayrollGlLine[] = []
  for (const [wn, ma, amount, description] of pairs) {
    if (!(amount > 0)) continue
    const doc = wn === '231' || ma === '231' ? listName : null
    out.push({ account_number: wn, side: 'Wn', amount, description, settlement_doc: wn === '231' ? doc : null })
    out.push({ account_number: ma, side: 'Ma', amount, description, settlement_doc: ma === '231' ? doc : null })
  }
  return out
}

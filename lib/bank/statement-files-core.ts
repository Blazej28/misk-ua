import { monthLabelLower, shiftMonth } from '@/lib/months'

/**
 * Wyciąg z banku (oryginalny PDF z logo banku) za miesiąc, osobno dla każdego rachunku firmy – czyste reguły.
 *
 * Od 2. dnia miesiąca klient dostaje codziennie przypomnienie o wyciągach za poprzedni miesiąc, aż je wgra.
 * Dotyczy firm z księgową w MiSK i rachunków z włączonym przypominaniem (statement_reminder), których właściciel
 * nie ukrył przed księgową („Pokaż księgowej ten rachunek” = nie).
 */

/** Pierwszy miesiąc, o który program pyta sam (włączone 22.12.2026: starszych wyciągów nie wymagamy wstecz). */
export const STATEMENTS_FROM_MONTH = '2026-12'
/** Od którego dnia miesiąca przypominamy */
export const REMIND_FROM_DAY = 2
/** Do którego dnia księgowa potrzebuje wyciągów */
export const STATEMENTS_DUE_DAY = 15
/** Dzwonek i telefon codziennie, e-mail tylko w te dni (żeby nie zasypać skrzynki) */
export const EMAIL_DAYS: readonly number[] = [2, 7, 12, 14]

export const STATEMENT_NOTICE_KIND = 'bank_statement_reminder'
export const statementsLink = (month: string) => `/invoices/bank?wyciagi=${month}`

export const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)

/** Miesiąc, o który przypominamy w danym dniu (poprzedni), albo null – 1. dnia i przed startem funkcji. */
export function monthToRemind(today: string): string | null {
  if (Number(today.slice(8, 10)) < REMIND_FROM_DAY) return null
  const month = shiftMonth(today.slice(0, 7), -1)
  return month >= STATEMENTS_FROM_MONTH ? month : null
}

export const emailToday = (today: string) => EMAIL_DAYS.includes(Number(today.slice(8, 10)))

export interface StatementAccount {
  id: string
  name: string | null
  bank_name: string | null
  account_number: string | null
  status?: string | null
  accountant_access?: boolean | null
  statement_reminder?: boolean | null
  created_at: string
}

/** Rachunek, z którego wyciąg jest dla księgowej: aktywny i nieukryty przed nią przez właściciela. */
export const statementAccount = (a: StatementAccount) => a.status !== 'rejected' && a.accountant_access !== false

/** Czy przypominać sam o wyciągu z rachunku za miesiąc: rachunek dodany do MiSK po tym miesiącu nie jest wymagany. */
export function remindsFor(a: StatementAccount, month: string): boolean {
  return (
    statementAccount(a) && a.statement_reminder !== false && a.created_at.slice(0, 10) < `${shiftMonth(month, 1)}-01`
  )
}

/** „mBank firmowe …1234” – bez pełnego numeru (treść trafia na ekran telefonu i do e-maila). */
export function accountShort(a: Pick<StatementAccount, 'name' | 'bank_name' | 'account_number'>): string {
  const tail = String(a.account_number ?? '')
    .replace(/\s/g, '')
    .slice(-4)
  return `${a.name || a.bank_name || 'Рахунок'}${tail ? ` …${tail}` : ''}`
}

const plDate = (iso: string) => iso.split('-').reverse().join('.')

/** Treść przypomnienia: automatycznego (byAccountant = false) albo wysłanego przyciskiem „Przypomnij”. */
export function statementReminder(accounts: StatementAccount[], month: string, today: string, byAccountant = false) {
  const due = `${shiftMonth(month, 1)}-${STATEMENTS_DUE_DAY}`
  const list = accounts.map(accountShort).join(', ')
  const label = monthLabelLower(month)
  return {
    title: `${byAccountant ? 'Бухгалтер просить: завантажте' : 'Завантажте'} ${accounts.length === 1 ? 'виписку' : 'виписки'} з банку за ${label}`,
    body:
      `Бракує: ${list}. Увійдіть у банк, завантажте PDF-виписку за весь місяць і додайте її в MiSK (Банківські виписки → «Виписки з банку для бухгалтера»). ` +
      (today <= due ? `Бухгалтеру вона потрібна до ${plDate(due)}.` : 'Бухгалтер чекає на цей документ.'),
  }
}

/** Miesiąc wyciągu z okresu odczytanego z PDF – tylko gdy okres to dokładnie jeden pełny miesiąc. */
export function fullMonthOf(period: { from: string; to: string } | null | undefined): string | null {
  if (!period) return null
  const month = period.from.slice(0, 7)
  if (!isMonth(month) || period.from !== `${month}-01`) return null
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  return period.to === last ? month : null
}

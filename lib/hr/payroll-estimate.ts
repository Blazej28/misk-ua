/**
 * Szacunek PIT-4 (zaliczki od wynagrodzeń) i ZUS z list płac i rachunków w Kadrach – pokazywany klientowi
 * w „Do zapłaty”, dopóki księgowa nie prześle właściwej kwoty za ten miesiąc. Czyste funkcje (testy: tests/payroll-estimate.test.ts).
 *
 * Okres = miesiąc wypłaty (data wypłaty listy): zaliczki pobrane w grudniu płaci się do 20 stycznia (PIT-4R),
 * składki od wynagrodzeń wypłaconych w grudniu idą w DRA za grudzień – do 15 (osoby prawne) albo 20 stycznia.
 */
import { dueDateFor } from '@/lib/tax/due-dates'
import { zusDueDay } from '@/lib/zus/status'
import { round2 } from '@/lib/utils'

export interface EstimateList {
  id: string
  name: string
  payment_date: string | null
  pay_period_end: string | null
  status: string
  entries: {
    pit_tax: number | string | null
    zus_employee: number | string | null
    health_insurance: number | string | null
    zus_employer: number | string | null
  }[]
}

/** Rachunki do umów zlecenia / o dzieło z list obecności wystawione w miesiącu (bez osób z wgranych list rachunków). */
export interface AttendanceBills {
  month: string
  label: string
  pit: number
  /** DRA od tych rachunków: składki zleceniobiorcy, zdrowotna, płatnika, FP i FGŚP */
  zus: number
}

export interface PayrollEstimate {
  id: string
  tax_type: 'PIT4' | 'ZUS'
  month: string // YYYY-MM – okres (miesiąc wypłaty)
  amount: number
  due_date: string
  lists: string[]
}

const n = (v: unknown) => Number(v) || 0

/**
 * Szacunki z list (bez projektów i archiwum), pomijając miesiące, za które księgowa już przesłała kwotę
 * tego rodzaju (`known`: klucze „YYYY-MM|PIT4” / „YYYY-MM|ZUS”) i terminy starsze niż `since` (RRRR-MM-DD).
 */
export function estimatePayrollDue(
  lists: EstimateList[],
  opts: { legalForm?: string | null; known: Set<string>; since: string; bills?: AttendanceBills[] },
): PayrollEstimate[] {
  const acc = new Map<string, PayrollEstimate>()
  const sources = [
    ...lists
      .filter(l => l.status !== 'draft' && l.status !== 'archived')
      .map(l => ({
        name: l.name,
        month: (l.payment_date ?? l.pay_period_end ?? '').slice(0, 7),
        pit: round2(l.entries.reduce((a, e) => a + n(e.pit_tax), 0)),
        zus: round2(l.entries.reduce((a, e) => a + n(e.zus_employee) + n(e.health_insurance) + n(e.zus_employer), 0)),
      })),
    ...(opts.bills ?? []).map(b => ({ name: b.label, month: b.month, pit: round2(b.pit), zus: round2(b.zus) })),
  ]
  for (const l of sources) {
    const month = l.month
    if (!/^\d{4}-\d{2}$/.test(month)) continue
    const { pit, zus } = l
    const add = (tax_type: 'PIT4' | 'ZUS', amount: number, day: number) => {
      if (amount <= 0.005 || opts.known.has(`${month}|${tax_type}`)) return
      const due_date = dueDateFor(month, day, tax_type)
      if (due_date < opts.since) return
      const key = `${month}|${tax_type}`
      const cur = acc.get(key) ?? { id: `est-${key}`, tax_type, month, amount: 0, due_date, lists: [] }
      cur.amount = round2(cur.amount + amount)
      cur.lists.push(l.name)
      acc.set(key, cur)
    }
    add('PIT4', pit, 20)
    add('ZUS', zus, zusDueDay(opts.legalForm))
  }
  return [...acc.values()].sort((a, b) => a.due_date.localeCompare(b.due_date) || a.tax_type.localeCompare(b.tax_type))
}

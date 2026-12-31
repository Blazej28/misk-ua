/**
 * Rok podatkowy listy płac = rok wypłaty (art. 11 ust. 1 ustawy o PIT – przychód otrzymany lub postawiony
 * do dyspozycji; składki ZUS i limit 30-krotności także wg daty wypłaty). Bez daty wypłaty – koniec okresu,
 * jak w PIT-11/PIT-4R (lib/payer/declarations.ts)..
 */
export interface PayrollListDates {
  id?: string
  pay_period_start: string
  pay_period_end?: string | null
  payment_date?: string | null
}

export function payrollSettleDate(l: PayrollListDates): string {
  return String(l.payment_date ?? l.pay_period_end ?? l.pay_period_start).slice(0, 10)
}

/**
 * Listy wypłacone w tym samym roku podatkowym przed bieżącą (narastające sumy: próg 120 000 zł,
 * limit ulgi dla młodych, 30-krotność). Ta sama data wypłaty: wcześniejszy okres pracy idzie pierwszy.
 */
export function earlierListsInTaxYear(lists: PayrollListDates[], current: PayrollListDates, taxYear: string): string[] {
  const cur = payrollSettleDate(current)
  return lists
    .filter(l => {
      const d = payrollSettleDate(l)
      if (d.slice(0, 4) !== taxYear) return false
      return d < cur || (d === cur && l.pay_period_start < current.pay_period_start)
    })
    .map(l => String(l.id))
}

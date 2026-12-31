/**
 * Rachunek przepływów pieniężnych metodą pośrednią (uproszczony układ z załącznika nr 1 do UoR)
 * z porównania bilansu otwarcia i bilansu na dzień oraz wyniku i amortyzacji z RZiS.
 * Suma przepływów zawsze równa się zmianie środków pieniężnych (B.III aktywów).
 */

import type { Statements } from './ledger'
import { round2 } from '@/lib/utils'

export interface CashFlowRow {
  key: string
  label: string
  value: number
  total?: boolean
}

export function cashFlow(
  open: Statements,
  close: Statements,
): { rows: CashFlowRow[]; cashOpen: number; cashClose: number } {
  const v = (s: Statements, k: string) => s.balance.find(b => b.key === k)?.value ?? 0
  const d = (k: string) => round2(v(close, k) - v(open, k))
  const nr = close.netResult
  const dep = close.pl.find(p => p.key === 'B.I')?.value ?? 0
  const opItems: CashFlowRow[] = [
    { key: 'A.I', label: 'I. Zysk (strata) netto', value: nr },
    { key: 'A.II.1', label: 'Amortyzacja', value: dep },
    { key: 'A.II.2', label: 'Zmiana stanu rezerw', value: d('PB.I') },
    { key: 'A.II.3', label: 'Zmiana stanu zapasów', value: -d('AB.I') },
    { key: 'A.II.4', label: 'Zmiana stanu należności', value: -d('AB.II') },
    { key: 'A.II.5', label: 'Zmiana stanu zobowiązań krótkoterminowych', value: d('PB.III') },
    {
      key: 'A.II.6',
      label: 'Zmiana stanu rozliczeń międzyokresowych',
      value: round2(d('PB.IV') - d('AB.IV') - d('AA.V')),
    },
  ]
  const op = round2(opItems.reduce((s, r) => s + r.value, 0))
  const invItems: CashFlowRow[] = [
    {
      key: 'B.II.1',
      label: 'Nabycie wartości niematerialnych i rzeczowych aktywów trwałych (netto)',
      value: round2(-(d('AA.I') + d('AA.II') + dep)),
    },
    {
      key: 'B.II.2',
      label: 'Zmiana należności i inwestycji długoterminowych',
      value: round2(-(d('AA.III') + d('AA.IV'))),
    },
  ]
  const inv = round2(invItems.reduce((s, r) => s + r.value, 0))
  const finItems: CashFlowRow[] = [
    {
      key: 'C.I.1',
      label: 'Zmiana kapitału podstawowego i zapasowego',
      value: round2(d('PA.I') + d('PA.II') + d('PA.III') + d('PA.IV') - d('AC') - d('AD')),
    },
    { key: 'C.I.2', label: 'Zmiana zobowiązań długoterminowych (kredyty, pożyczki)', value: d('PB.II') },
    {
      key: 'C.II.1',
      label: 'Dywidendy i inne wypłaty z wyniku / zmiany kapitałów z wyniku',
      value: round2(d('PA.VI') + d('PA.VII') + d('PA.VIII') - nr),
    },
  ]
  const fin = round2(finItems.reduce((s, r) => s + r.value, 0))
  const cashOpen = v(open, 'AB.III')
  const cashClose = v(close, 'AB.III')
  const rows: CashFlowRow[] = [
    { key: 'A', label: 'A. Przepływy pieniężne z działalności operacyjnej', value: 0, total: true },
    ...opItems,
    { key: 'A.III', label: 'III. Przepływy z działalności operacyjnej netto', value: op, total: true },
    { key: 'B', label: 'B. Przepływy pieniężne z działalności inwestycyjnej', value: 0, total: true },
    ...invItems,
    { key: 'B.III', label: 'III. Przepływy z działalności inwestycyjnej netto', value: inv, total: true },
    { key: 'C', label: 'C. Przepływy pieniężne z działalności finansowej', value: 0, total: true },
    ...finItems,
    { key: 'C.III', label: 'III. Przepływy z działalności finansowej netto', value: fin, total: true },
    { key: 'D', label: 'D. Przepływy pieniężne netto razem', value: round2(op + inv + fin), total: true },
    { key: 'F', label: 'F. Środki pieniężne na początek okresu', value: cashOpen, total: true },
    { key: 'G', label: 'G. Środki pieniężne na koniec okresu', value: cashClose, total: true },
  ]
  return { rows, cashOpen, cashClose }
}

import { readCarSplit, splitCost } from '@/lib/vehicles/car-split'
import { purchaseCost } from '@/lib/kpir/purchase-cost'
import { round2 } from '@/lib/utils'
import { deductionShare } from './tax-dates'

/** Kategorie zakupu, które nie są kosztem podatkowym w dniu zakupu: środek trwały (kosztem jest amortyzacja) i NKUP. */
const NOT_A_COST = new Set(['fixed_asset', 'not_tax_cost'])

/**
 * Koszt podatkowy z faktury zakupu w PLN: u czynnego podatnika VAT netto + VAT, którego nie można odliczyć,
 * u zwolnionego brutto, a przy samochodzie używanym też prywatnie 75% tej kwoty (art. 16 ust. 1 pkt 51 i ust. 5a
 * ustawy o CIT, art. 23 ust. 1 pkt 46a i ust. 5a ustawy o PIT; objaśnienia MF z 9.04.2020, przykład 15).
 */
export function taxCost(
  p: { net: number; vat: number; category?: string | null; deduction?: string | null; split?: unknown },
  vatPayer: boolean,
): number {
  // Faktura podzielona na auta: każda część ma własne odliczenie VAT i własną część kosztu
  const parts = readCarSplit(p.split)
  if (parts) return splitCost(parts, p.net, p.vat, vatPayer)
  const category = p.category ?? null
  if (category && NOT_A_COST.has(category)) return 0
  if (!vatPayer || category === 'car_mixed' || category === 'no_vat_deduction')
    return purchaseCost(p.net, p.vat, category, vatPayer).amount
  return round2(p.net + p.vat * (1 - deductionShare(p.deduction)))
}

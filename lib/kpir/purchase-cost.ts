import { round2 } from '@/lib/utils'

/** Wartość kosztu z faktury zakupu wg kategorii i statusu VAT (netto + nieodliczony VAT, auto mieszane 75%). */
export function purchaseCost(
  net: number,
  vat: number,
  category: string | null,
  vatPayer: boolean,
): { amount: number; note: string | null } {
  if (!vatPayer) {
    const gross = net + vat
    return category === 'car_mixed'
      ? { amount: round2(gross * 0.75), note: 'Pojazd mieszany: 75% wydatku' }
      : { amount: round2(gross), note: null }
  }
  switch (category) {
    case 'no_vat_deduction':
      return { amount: round2(net + vat), note: 'VAT nieodliczony w koszcie' }
    case 'car_mixed':
      return { amount: round2((net + vat * 0.5) * 0.75), note: 'Pojazd mieszany: 75% z netto i 50% nieodliczonego VAT' }
    default:
      return { amount: round2(net), note: null }
  }
}

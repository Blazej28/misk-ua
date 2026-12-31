import { HOME_CURRENCY } from '@/lib/country'
import { round2 } from '@/lib/utils'
import { readInvoiceDoc } from '@/lib/invoice-doc'

/**
 * Podsumowanie VAT e-faktury pobranej z KSeF (odczyt przez wspólny model lib/invoice-doc):
 * kwoty wg grup stawek (w PLN), kody GTU z pozycji, rodzaj faktury.
 */
export interface FaSummary {
  kind: string
  currency: string
  /** netto i VAT w PLN wg grup FA: '1' (23/22), '2' (8/7), '3' (5), '4' (taxi), '5' (OSS), '6_1', '6_2', '6_3', '7', '8', '9', '10', '11' */
  groups: Record<string, { net: number; vat: number }>
  gtu: string[]
  /** Stawki z pozycji (P_12), bez powtórzeń, np. ['23'] albo ['oo'] */
  lineRates: string[]
  saleDate: string | null
  buyerCountry: string | null
  buyerEuCode: string | null
  buyerEuVat: string | null
  buyerOtherId: string | null
  /** Odwrotne obciążenie (Adnotacje/P_18 = 1) albo pozycje „oo” (P_13_10): VAT rozlicza nabywca */
  reverseCharge: boolean
  /** Sprzedawca (Podmiot1): kod kraju UE z numeru VAT UE albo kraj z adresu; null = Polska / brak danych */
  sellerEuCode: string | null
  sellerVatId: string | null
  sellerCountry: string | null
}

/**
 * @param fallbackRate kurs zapisany przy fakturze (średni NBP), gdy XML nie podaje KursWaluty
 */
export function faSummary(xml: string, fallbackRate?: number | null): FaSummary | null {
  const doc = readInvoiceDoc(xml)
  if (!doc) return null
  const currency = doc.currency
  const foreign = currency !== HOME_CURRENCY
  // Kurs: KursWalutyZ (zaliczki) albo z pozycji; dla stawek z podatkiem mamy VAT w PLN (P_14_xW)
  const rate = foreign ? doc.fxRate || Number(fallbackRate) || 0 : 1
  const groups: FaSummary['groups'] = {}
  for (const [g, s] of Object.entries(doc.sums)) {
    if (['1', '2', '3', '4'].includes(g)) {
      const vatPln = foreign ? (s.vatHome ?? 0) : s.vat
      const r = foreign ? rate || (s.vat ? vatPln / s.vat : 0) : 1
      groups[g] = { net: round2(s.net * r), vat: round2(vatPln) }
    } else {
      groups[g] = { net: round2(s.net * (foreign ? rate : 1)), vat: g === '5' ? round2(s.vat) : 0 }
    }
  }
  const gtu = [...new Set(doc.lines.map(l => l.gtu ?? '').filter(Boolean))]
  const sellerCountry = doc.seller.country ?? null
  return {
    kind: doc.kind ?? 'VAT',
    currency,
    groups,
    gtu,
    lineRates: [
      ...new Set(
        doc.lines
          .filter(l => !l.before)
          .map(l => String(l.rate ?? '').trim())
          .filter(Boolean),
      ),
    ],
    saleDate: doc.saleDate ?? null,
    buyerCountry: doc.buyerIds.idCountry ?? null,
    buyerEuCode: doc.buyerIds.euCode ?? null,
    buyerEuVat: doc.buyerIds.euVat ?? null,
    buyerOtherId: doc.buyerIds.otherId ?? null,
    reverseCharge: doc.annotations.reverseCharge || doc.sums['10'] !== undefined,
    sellerEuCode: doc.sellerIds.euCode ?? null,
    sellerVatId: doc.sellerIds.euVat ? `${doc.sellerIds.euCode ?? ''}${doc.sellerIds.euVat}` : null,
    sellerCountry: sellerCountry && sellerCountry !== 'PL' ? sellerCountry : null,
  }
}

export { round2 }

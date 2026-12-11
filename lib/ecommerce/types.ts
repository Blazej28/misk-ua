/**
 * Sprzedaż internetowa (Allegro i operatorzy płatności) – typy wspólne.
 *
 * Zamówienie z platformy (ShopOrderInput) łączy się z fakturą sprzedaży, a operacje operatora płatności
 * (SettlementOpInput: wpłata kupującego, zwrot, prowizja / opłata, wypłata na rachunek) z zamówieniem,
 * fakturą i zbiorczym przelewem na wyciągu.
 */

/** Platformy sprzedaży i operatorzy płatności obsługiwani w tej wersji kraju. */
export type ShopPlatform = 'prom' | 'rozetka' | 'paypal' | 'liqpay' | 'wayforpay'

export type OpKind = 'payment' | 'refund' | 'fee' | 'payout' | 'other'

export interface ShopOrderLine {
  offerId: string | null
  /** Sygnatura / kod produktu sprzedawcy (offer.external.id na Allegro) – najlepszy klucz do magazynu. */
  sku: string | null
  name: string
  qty: number
  /** Cena brutto za sztukę */
  unitGross: number
  currency: string
}

export interface ShopOrderInput {
  externalId: string
  orderDate: string
  status: string
  buyerLogin: string | null
  buyerName: string | null
  buyerEmail: string | null
  buyerCompany: string | null
  buyerNip: string | null
  buyerAddress: string | null
  buyerPostalCode: string | null
  buyerCity: string | null
  buyerCountry: string | null
  invoiceRequired: boolean
  paymentId: string | null
  paymentProvider: string | null
  paymentType: string | null
  paidAmount: number | null
  total: number
  deliveryCost: number
  currency: string
  marketplace: string | null
  lines: ShopOrderLine[]
}

export interface SettlementOpInput {
  /** Klucz bez dubli (ten sam plik / ta sama operacja z API drugi raz) */
  dedupeKey: string
  provider: string
  kind: OpKind
  opType: string | null
  occurredAt: string
  opDate: string
  amount: number
  currency: string
  /** Prowizja pobrana przy tej operacji (PayPal / P24 podają ją w tym samym wierszu) */
  fee: number | null
  externalId: string | null
  paymentId: string | null
  orderExternalId: string | null
  payoutId: string | null
  wallet: string | null
  participant: string | null
  description: string | null
}

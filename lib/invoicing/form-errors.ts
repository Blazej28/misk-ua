import { isValidUaTaxId, TAX_ID_T } from '@/lib/country/ua/ids'

/**
 * Braki, które formularz faktury pokazuje od razu przy polach po „Wystaw”. To część reguł serwera
 * (lib/invoicing/invoice-service.ts), nigdy ostrzejsza: resztę sprawdza serwer i podaje w ramce u góry.
 */
export type InvoiceField = 'buyer_nip' | 'buyer_eu_code' | 'buyer_tax_id' | 'buyer_name' | `item-${number}-name`

export const fieldId = (k: InvoiceField) => `faktura-${k}`
export const fieldErrorId = (k: InvoiceField) => `faktura-${k}-blad`

type Buyer = {
  buyer_id_type: string
  buyer_nip: string
  buyer_eu_code: string
  buyer_tax_id: string
  buyer_name: string
}
type Item = { name?: string | null; unit_price?: unknown }

const has = (v: unknown) => String(v ?? '').trim() !== ''
const priced = (i: Item) => Number(String(i.unit_price ?? '').replace(',', '.')) !== 0

/** W kolejności na ekranie; pusta lista = formularz można wysłać. */
export function invoiceFieldErrors(f: Buyer, items: Item[]): [InvoiceField, string][] {
  const out: [InvoiceField, string][] = []
  if (f.buyer_id_type === 'NIP') {
    if (!has(f.buyer_nip))
      out.push(['buyer_nip', 'Введіть код покупця. Для приватної особи змініть «Ідентифікатор» на «немає».'])
    else if (!isValidUaTaxId(f.buyer_nip)) out.push(['buyer_nip', TAX_ID_T.buyerInvalid])
  }
  if (f.buyer_id_type === 'UE' && !has(f.buyer_eu_code)) out.push(['buyer_eu_code', 'Вкажіть код країни.'])
  if ((f.buyer_id_type === 'UE' || f.buyer_id_type === 'OTHER') && !has(f.buyer_tax_id))
    out.push(['buyer_tax_id', 'Введіть номер покупця.'])
  if (!has(f.buyer_name)) out.push(['buyer_name', 'Введіть назву покупця.'])
  // Puste wiersze serwer pomija, ale choć jedna pozycja musi być, a pozycja z ceną musi mieć nazwę
  const used = items.map(i => has(i.name) || priced(i))
  items.forEach((i, n) => {
    if (!has(i.name) && (used[n] || (n === 0 && !used.includes(true))))
      out.push([`item-${n}-name`, 'Вкажіть, що ви продаєте.'])
  })
  return out
}

import { describe, expect, it } from 'vitest'
import { invoiceFieldErrors } from '@/lib/invoicing/form-errors'
import { buildInvoice } from '@/lib/invoicing/invoice-service'

const empty = { buyer_id_type: 'NIP' as const, buyer_nip: '', buyer_eu_code: '', buyer_tax_id: '', buyer_name: '' }
const ok = { ...empty, buyer_nip: '14360570', buyer_name: 'Alfa' }
const item = { name: '', quantity: 1, unit: 'szt', unit_price: '', vat_rate: '23' }
const keys = (...a: Parameters<typeof invoiceFieldErrors>) => invoiceFieldErrors(...a).map(([k]) => k)

describe('formularz faktury: braki przy polach', () => {
  it('pusty formularz wskazuje NIP, nazwę i pierwszą pozycję w kolejności na ekranie', () => {
    expect(keys(empty, [item, item])).toEqual(['buyer_nip', 'buyer_name', 'item-0-name'])
  })
  it('zły NIP, brak numeru VAT UE, osoba prywatna bez numeru', () => {
    expect(keys({ ...ok, buyer_nip: '1234567890' }, [{ name: 'x' }])).toEqual(['buyer_nip'])
    expect(keys({ ...ok, buyer_id_type: 'UE' }, [{ name: 'x' }])).toEqual(['buyer_eu_code', 'buyer_tax_id'])
    expect(keys({ ...empty, buyer_id_type: 'NONE', buyer_name: 'Jan' }, [{ name: 'x' }])).toEqual([])
  })
  it('pusty wiersz jest pomijany, wiersz z ceną musi mieć nazwę', () => {
    expect(keys(ok, [{ name: 'Usługa' }, item])).toEqual([])
    expect(keys(ok, [{ name: 'Usługa' }, { ...item, unit_price: '10,50' }])).toEqual(['item-1-name'])
  })
  it('formularz nie jest ostrzejszy od serwera', () => {
    for (const f of [empty, ok, { ...ok, buyer_id_type: 'OTHER' as const }, { ...ok, buyer_nip: '1' }])
      for (const items of [[item], [{ ...item, name: 'Usługa' }], [{ ...item, unit_price: '5' }]]) {
        const r = buildInvoice({ ...f, items } as unknown as Parameters<typeof buildInvoice>[0], true)
        if (invoiceFieldErrors(f, items).length) expect('errors' in r && r.errors.length).toBeTruthy()
      }
  })
})

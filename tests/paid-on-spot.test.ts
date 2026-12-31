import { describe, expect, it } from 'vitest'
import { methodFromText, pickCardTx, spotPaymentFromXml, statementCovers } from '@/lib/invoicing/paid-on-spot-core'

const fa = (p: string) =>
  `<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Fa><Platnosc>${p}</Platnosc></Fa></Faktura>`

describe('spotPaymentFromXml', () => {
  it('gotówka z datą zapłaty (jak MEGAPOL)', () => {
    expect(
      spotPaymentFromXml(
        fa('<Zaplacono>1</Zaplacono><DataZaplaty>2026-11-26</DataZaplaty><FormaPlatnosci>1</FormaPlatnosci>'),
      ),
    ).toEqual({ method: 'cash', date: '2026-11-26' })
  })
  it('karta i BLIK; prefiks przestrzeni nazw', () => {
    expect(
      spotPaymentFromXml('<tns:Zaplacono>1</tns:Zaplacono><tns:FormaPlatnosci>2</tns:FormaPlatnosci>', '2026-10-01'),
    ).toEqual({ method: 'card', date: '2026-10-01' })
    expect(spotPaymentFromXml(fa('<Zaplacono>1</Zaplacono><FormaPlatnosci>7</FormaPlatnosci>'))?.method).toBe('mobile')
  })
  it('opis płatności bez kodu', () => {
    expect(spotPaymentFromXml(fa('<Zaplacono>1</Zaplacono><OpisPlatnosci>Gotówka</OpisPlatnosci>'))?.method).toBe(
      'cash',
    )
    expect(spotPaymentFromXml(fa('<Zaplacono>1</Zaplacono><OpisPlatnosci>BLIK</OpisPlatnosci>'))?.method).toBe('mobile')
    expect(spotPaymentFromXml(fa('<Zaplacono>1</Zaplacono><OpisPlatnosci>przelew PayU</OpisPlatnosci>'))).toBeNull()
  })
  it('bez „Zapłacono” albo przelew → nic', () => {
    expect(spotPaymentFromXml(fa('<FormaPlatnosci>1</FormaPlatnosci>'))).toBeNull()
    expect(spotPaymentFromXml(fa('<Zaplacono>1</Zaplacono><FormaPlatnosci>6</FormaPlatnosci>'))).toBeNull()
    expect(spotPaymentFromXml(null)).toBeNull()
  })
})

describe('karta a wyciąg', () => {
  it('methodFromText', () => {
    expect(methodFromText('Karta płatnicza')).toBe('card')
    expect(methodFromText('przelew')).toBeNull()
  })
  it('statementCovers: wyciąg musi sięgać 3 dni po zapłacie', () => {
    expect(statementCovers({ min: '2026-08-28', max: '2026-11-26' }, '2026-10-05')).toBe(true)
    expect(statementCovers({ min: '2026-08-28', max: '2026-11-26' }, '2026-11-25')).toBe(false)
    expect(statementCovers({ min: null, max: null }, '2026-10-05')).toBe(false)
  })
  it('pickCardTx: wolny wydatek przed powiązanym, potem najbliższy dzień', () => {
    const txs = [
      { id: 'a', booking_date: '2026-10-06', amount: -22, matched_amount: 22, status: 'matched' },
      { id: 'b', booking_date: '2026-10-09', amount: -22, matched_amount: 0, status: 'new' },
      { id: 'c', booking_date: '2026-10-07', amount: -23, matched_amount: 0, status: 'new' },
    ]
    expect(pickCardTx(txs, 22, '2026-10-07')?.id).toBe('b')
    expect(pickCardTx(txs.slice(0, 1), 22, '2026-10-07')?.id).toBe('a')
    expect(pickCardTx(txs, 50, '2026-10-07')).toBeNull()
  })
})

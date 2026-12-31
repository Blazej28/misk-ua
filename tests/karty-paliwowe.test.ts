import { describe, expect, it } from 'vitest'
import {
  buildRows,
  dedupeKeys,
  findHeader,
  fuelStats,
  mapHeaders,
  productKind,
  secondFills,
  type FuelTx,
} from '@/lib/fuel-cards/core'
import { parseCsv } from '@/lib/import/text'
import { moduleForPath } from '@/lib/modules'

const ORLEN = `Zestawienie transakcji;;;;;;;;;;
Okres: 01.12.2026 - 15.12.2026;;;;;;;;;;
Data transakcji;Godzina;Nr karty;Data ważności karty;Nr rejestracyjny;Nazwa stacji;Nazwa produktu;Ilość;Cena jedn.;Wartość netto;Wartość brutto;Przebieg
01.12.2026;08:15;7000 1234;12/28;WA 12345;Warszawa;ON Ekodiesel;50,00;6,00;243,90;300,00;100 000
08.12.2026;17:02;7000 1234;12/28;WA 12345;Radom;ON Ekodiesel;40,00;6,50;211,38;260,00;100 500
08.12.2026;17:05;7000 1234;12/28;WA 12345;Radom;Płyn do spryskiwaczy;2,00;15,00;24,39;30,00;
Razem;;;;;;;92,00;;479,67;590,00;`

const tx = (x: Partial<FuelTx>): FuelTx => ({
  id: 'x',
  card_id: 'k',
  vehicle_id: 'v',
  import_id: 'i',
  created_at: '2026-12-10T10:00:00Z',
  tx_date: '2026-12-01',
  tx_time: null,
  card_number: '1',
  registration: null,
  driver: null,
  product: 'ON',
  kind: 'fuel',
  liters: 40,
  amount: 260,
  currency: 'UAH',
  odometer: null,
  station: null,
  receipt: null,
  ...x,
})

describe('karty paliwowe', () => {
  it('zestawienie z opisem nad nagłówkiem i sumą na końcu', () => {
    const rows = parseCsv(ORLEN, ';')
    const h = findHeader(rows)!
    expect(h.row).toBe(2)
    const r = buildRows(rows, h.row, h.mapping)
    expect(r.skipped).toBe(1)
    expect(r.rows).toHaveLength(3)
    expect(r.rows[0]).toMatchObject({
      tx_date: '2026-12-01',
      tx_time: '08:15',
      card_number: '70001234',
      registration: 'WA12345',
      station: 'Warszawa',
      kind: 'fuel',
      liters: 50,
      amount: 300,
      odometer: 100000,
      currency: 'UAH',
    })
    expect(r.rows[2]).toMatchObject({ kind: 'other', odometer: null })
  })
  it('kolumny po angielsku; kwota netto nigdy nie udaje brutto', () => {
    expect(
      mapHeaders([
        'Transaction Date',
        'Card Number',
        'License Plate',
        'Product Name',
        'Quantity',
        'Net Amount',
        'Gross Amount',
      ]),
    ).toEqual({ date: 0, card: 1, registration: 2, product: 3, liters: 4, amount: 6 })
    expect(mapHeaders(['Data', 'Ilość', 'Kwota netto', 'Kwota VAT']).amount).toBeUndefined()
    // Zestawienia po niemiecku (karty używane w trasach zagranicznych)
    expect(
      mapHeaders([
        'Lieferdatum',
        'Zeit',
        'Karte',
        'Kfz-Kennzeichen',
        'Warenart',
        'Menge',
        'Nettobetrag',
        'Betrag brutto',
      ]),
    ).toEqual({ date: 0, time: 1, card: 2, registration: 3, product: 4, liters: 5, amount: 7 })
  })
  it('paliwo i inne zakupy', () => {
    const kinds = (list: string[]) => list.map(p => productKind(p, 10))
    expect(
      kinds(['ON', 'PB95', 'Verva 98', 'Olej napędowy', 'LPG', 'Benzyna bezołowiowa 95', 'V-Power Diesel']),
    ).toEqual(Array(7).fill('fuel'))
    expect(kinds(['Gaz płynny LPG', 'GAZ PŁYNNY', 'EURO 95', 'E10', 'E5'])).toEqual(Array(5).fill('fuel'))
    expect(kinds(['AdBlue', 'Myjnia', 'Opłata autostradowa', 'Płyn do spryskiwaczy', 'Olej silnikowy 5W30'])).toEqual(
      Array(5).fill('other'),
    )
    expect([productKind(null, 30), productKind(null, null)]).toEqual(['fuel', 'other'])
  })
  it('klucze: ten sam plik daje te same, dwa takie same wiersze różne', () => {
    const [a] = [tx({})]
    expect(dedupeKeys([a, a])).toEqual(dedupeKeys([a, a]))
    expect(new Set(dedupeKeys([a, a])).size).toBe(2)
  })
  it('spalanie i koszt km bez pierwszego tankowania; bez licznika nic nie zgadujemy', () => {
    const list = [
      tx({ tx_date: '2026-12-01', odometer: 1000, liters: 50, amount: 300 }),
      tx({ tx_date: '2026-12-08', odometer: 1500, liters: 40, amount: 260 }),
      tx({ tx_date: '2026-12-08', kind: 'other', product: 'Myjnia', liters: null, amount: 30 }),
    ]
    expect(fuelStats(list)).toEqual({ liters: 90, fuel: 560, other: 30, distance: 500, per100: 8, perKm: 0.52 })
    expect(fuelStats([tx({}), tx({})])).toMatchObject({ distance: null, per100: null, perKm: null })
    // Storno: pomyłkowe tankowanie i jego cofnięcie nie zmieniają spalania
    const storno = [
      tx({ odometer: 1000, liters: 40 }),
      tx({ tx_date: '2026-12-02', liters: 60 }),
      tx({ tx_date: '2026-12-02', tx_time: '23:00', liters: -60 }),
      tx({ tx_date: '2026-12-10', odometer: 1500, liters: 40 }),
    ]
    expect(fuelStats(storno)).toMatchObject({ liters: 80, distance: 500, per100: 8 })
    expect(fuelStats([tx({ odometer: 2000 }), tx({ tx_date: '2026-12-02', odometer: 1000 })]).distance).toBeNull()
  })
  it('drugie tankowanie tego samego dnia na tej samej karcie', () => {
    const list = [
      tx({ id: 'b', tx_time: '18:00' }),
      tx({ id: 'a', tx_time: '08:00' }),
      tx({ id: 'c', card_id: 'inna' }),
    ]
    expect([...secondFills(list)]).toEqual(['b'])
  })
  it('ekran należy do modułu', () => expect(moduleForPath('/karty-paliwowe')).toBe('fuel_cards'))
})

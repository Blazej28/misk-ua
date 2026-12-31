import { describe, it, expect } from 'vitest'
import { DIFFERENT, farTwin, markCovered, pairExisting, pairScore, isLaterTwin, type StoredTx } from '@/lib/bank/dedupe'

const ACC = '11222233334444555566667777'
const tx = (booking_date: string, amount: number, title: string | null, extra: Record<string, unknown> = {}) => ({
  booking_date,
  amount,
  currency: 'PLN',
  title,
  ...extra,
})
const row = (
  booking_date: string,
  amount: number,
  title: string | null,
  n: number,
  extra: Partial<StoredTx> = {},
): StoredTx => ({
  booking_date,
  amount: amount.toFixed(2),
  currency: 'PLN',
  title,
  dedupe_key: `v2|${ACC}|${booking_date}|${amount.toFixed(2)}|PLN#${n}`,
  ...extra,
})

describe('pairScore', () => {
  it('różne opłaty 1,10 zł to różne operacje', () => {
    expect(
      pairScore(
        tx('2026-11-23', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.'),
        tx('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.'),
      ),
    ).toBe(-1)
  })
  it('ten sam numer referencyjny łączy różne opisy (historia rachunku i wyciąg)', () => {
    const a = tx('2026-08-28', -588.96, 'Płatność web - kod mobilny Allegro.pl', { bank_ref: '00000012345678901' })
    const b = tx(
      '2026-08-29',
      -588.96,
      'Tel.:48500100200 Godz.18:32:35 Lokalizacja: Allegro.pl Nr ref: 00000012345678901',
    )
    expect(pairScore(a, b)).toBe(4)
  })
  it('słowa sklejone przez bank (połączenie z PKO) łączą się z historią rachunku', () => {
    const eb = tx('2026-11-04', -240.85, 'GdanskMETALZBYT S.A.PL CARD-PAYMENT', { bank_ref: 'O;1028' })
    const hist = tx('2026-11-02', -240.85, 'Płatność kartą METALZBYT S.A., Gdansk', {
      counterparty_name: 'METALZBYT S.A., Gdansk',
    })
    expect(pairScore(eb, hist)).toBe(2)
    expect(
      pairScore(
        tx('2026-11-26', -270.4, 'PoznanAllegroPL CARD-PAYMENT'),
        tx('2026-11-24', -270.4, 'Płatność kartą Allegro, Poznan'),
      ),
    ).toBe(2)
  })
  it('połączenie z bankiem: ten sam dzień i kwota przy innym opisie („COMMISSION” i „Prowizja”) liczą się po liczbie', () => {
    const file = [
      tx('2026-09-07', -28, '74165576248000168858956 COMMISSION'),
      tx('2026-09-07', -28, '74165576248000127071238 COMMISSION'),
    ]
    const stored = [
      row('2026-09-07', -28, 'PROWIZJA - WYPŁATA Z ATM KRAJOWEGO', 1),
      row('2026-09-07', -28, 'Prowizja', 2),
      row('2026-09-07', -28, null, 3),
    ]
    // bez liczenia po liczbie paruje się tylko zapis bez opisu (#3)
    expect(pairExisting(ACC, file, stored, { near: 'all' }).dup.size).toBe(1)
    expect(pairExisting(ACC, file, stored, { near: 'all', sameDayByCount: true }).dup.size).toBe(2)
    // w banku więcej operacji niż w pliku: nadwyżka się zapisuje
    expect(
      pairExisting(ACC, [...file, tx('2026-09-07', -28, 'COMMISSION')], stored.slice(0, 1), {
        near: 'all',
        sameDayByCount: true,
      }).dup.size,
    ).toBe(1)
  })
  it('karta z połączenia z bankiem 2 dni po historii rachunku to ta sama operacja', () => {
    const file = [tx('2026-11-18', -929.99, 'GDANSKANKER SERVICEPL CARD-PAYMENT', { bank_ref: 'O;1045' })]
    const stored = [row('2026-11-17', -929.99, 'Płatność kartą ANKER SERVICE, GDANSK', 1)]
    expect(pairExisting(ACC, file, stored, { near: 'all' }).dup.size).toBe(1)
  })
  it('kody płatności kartą: ten sam kod łączy, różne kody rozdzielają (także przy liczeniu po liczbie)', () => {
    const eb = tx('2026-11-29', -20, 'DublinFACEBK *YC6P8FS874IE CARD-PAYMENT', { bank_ref: 'O;520' })
    const mt = tx(
      '2026-11-27',
      -20,
      '0000000002000985226585 0706 4569910006175686Dublin IE FACEBK *YC6P8FS874 V0100629417498750',
    )
    expect(pairScore(eb, mt)).toBe(4)
    const other = tx('2026-12-01', -20, 'DublinFACEBK *63GJJE2974IE CARD-PAYMENT', { bank_ref: 'O;535' })
    expect(pairScore(other, mt)).toBe(DIFFERENT)
    // nowa płatność Facebook nie „zjada” starszej z wyciągu ani po dacie, ani po liczbie w tym samym dniu
    const stored = [
      row('2026-11-28', -20, 'FACEBK *R8U82GN874 V0100629417498750', 1),
      row('2026-12-01', -20, 'FACEBK *TNKVXEJ974', 1),
    ]
    expect(pairExisting(ACC, [other], stored, { near: 'all', sameDayByCount: true }).dup.size).toBe(0)
  })
  it('brak opisu po jednej stronie nie wyklucza pary', () => {
    expect(pairScore(tx('2026-10-14', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.'), tx('2026-10-14', -1.1, null))).toBe(1)
    expect(
      pairScore(
        tx('2026-10-11', 1915.22, '/VAT/1915,22/IDC/1234567890'),
        tx('2026-10-11', 1915.22, '1234FE00200100000'),
      ),
    ).toBe(1)
  })
})

describe('pairExisting', () => {
  it('3 operacje w pliku, 1 w bazie: tylko pasująca jest duplikatem, pozostałe dostają wolne numery', () => {
    const file = [
      tx('2026-11-23', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.'),
      tx('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.'),
      tx('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.'),
    ]
    const r = pairExisting(ACC, file, [row('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.', 1)])
    expect([...r.dup]).toEqual([1])
    expect(r.keys.map(k => k.split('#')[1])).toEqual(['2', '1', '3'])
  })
  it('identyczne operacje bez rozróżnienia: liczy się ich liczba', () => {
    const file = [1, 2, 3].map(() => tx('2026-11-20', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.'))
    const r = pairExisting(ACC, file, [row('2026-11-20', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.', 1)])
    expect(r.dup.size).toBe(1)
    expect(new Set(r.keys).size).toBe(3)
  })
  it('jedyna operacja z innym opisem niż zapisana nie jest duplikatem', () => {
    const r = pairExisting(
      ACC,
      [tx('2026-11-23', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.')],
      [row('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.', 1)],
    )
    expect(r.dup.size).toBe(0)
    expect(r.keys[0].endsWith('#2')).toBe(true)
  })
  it('ponowne wgranie tego samego: wszystko jest duplikatem z tymi samymi kluczami', () => {
    const file = [
      tx('2026-11-18', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.'),
      tx('2026-11-18', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.'),
    ]
    const stored = [
      row('2026-11-18', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.', 1),
      row('2026-11-18', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.', 2),
    ]
    const r = pairExisting(ACC, file, stored)
    expect(r.dup.size).toBe(2)
    expect(r.keys).toEqual(stored.map(s => s.dedupe_key))
  })
  it('data przesunięta o dzień (karta) z historii rachunku', () => {
    const file = [tx('2026-08-28', -588.96, 'Płatność web - kod mobilny Allegro.pl', { bank_ref: '00000012345678901' })]
    const stored = [row('2026-08-29', -588.96, 'Lokalizacja: Allegro.pl Nr ref: 00000012345678901', 1)]
    expect(pairExisting(ACC, file, stored, { near: false }).dup.size).toBe(0)
    const r = pairExisting(ACC, file, stored, { near: 'all' })
    expect([...r.otherDate]).toEqual([0])
  })
  it('pomyłka odczytu daty (zamieniony dzień z miesiącem)', () => {
    const r = pairExisting(ACC, [tx('2026-05-11', -100, 'ORLEN')], [row('2026-11-05', -100, 'ORLEN', 1)])
    expect([...r.otherDate]).toEqual([0])
  })
  it('operacje z innego rachunku nie są brane pod uwagę', () => {
    const other = {
      ...row('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.', 1),
      dedupe_key: 'v2|99888877776666555544443333|2026-11-23|-1.10|PLN#1',
    }
    expect(pairExisting(ACC, [tx('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.')], [other]).dup.size).toBe(0)
  })
})

describe('różni kontrahenci przy przesuniętej dacie', () => {
  it('wypłaty o tej samej kwocie dla różnych osób kilka dni później nie są duplikatem historii', () => {
    const file = [tx('2024-12-06', -3547.67, 'WYPŁATA LISTOPAD', { counterparty_name: 'LINOV DMYTRO' })]
    const stored = [row('2024-12-09', -3547.67, 'WYPŁATA LISTOPAD TRANSFER', 1, { counterparty_name: 'NOWAK PIOTR' })]
    expect(pairExisting(ACC, file, stored, { near: 'all' }).dup.size).toBe(0)
  })
  it('ten sam kontrahent z datą przesuniętą o 2 dni nadal jest duplikatem', () => {
    const file = [tx('2024-12-06', -3547.67, 'WYPŁATA LISTOPAD', { counterparty_name: 'NOWAK PIOTR' })]
    const stored = [row('2024-12-08', -3547.67, 'WYPŁATA LISTOPAD TRANSFER', 1, { counterparty_name: 'NOWAK PIOTR' })]
    expect(pairExisting(ACC, file, stored, { near: 'all' }).dup.size).toBe(1)
  })
})

describe('różnica salda Kupcy (8.12.2026)', () => {
  it('pensja tej samej osoby rok później nie jest „pomyłką odczytu daty” w pliku z banku', () => {
    const file = [tx('2024-04-09', -4113.07, 'WYPŁATA MARZEC', { counterparty_name: 'EWA LIPA' })]
    const stored = [row('2025-04-09', -4113.07, 'WYPŁATA MARZEC TRANSFER', 1, { counterparty_name: 'EWA LIPA' })]
    expect(pairExisting(ACC, file, stored, { near: 'all', misread: false }).dup.size).toBe(0)
  })
  it('opłata za kartę 22. dnia miesiąca rok później to inna operacja w historii rachunku', () => {
    const file = [tx('2024-06-22', -10, 'OPŁATA MIESIĘCZNA ZA KARTĘ 456991******7357, 16.05-15.06')]
    const stored = [row('2025-06-22', -10, 'OPŁATA MIESIĘCZNA ZA KARTĘ 456991******7357', 1)]
    expect(pairExisting(ACC, file, stored, { near: 'all', misread: false }).dup.size).toBe(0)
  })
  it('połączenie z bankiem: wypłaty tego samego dnia na różne rachunki nie parują się „po liczbie”', () => {
    const file = [
      tx('2026-12-07', -2028.53, 'WYPŁATA LISTOPAD TRANSFER', {
        counterparty_name: 'TESTOWY ADAM',
        counterparty_account: 'PL69160014591740485400000001',
        bank_ref: 'O;7184',
      }),
      tx('2026-12-07', -2028.53, 'WYPŁATA LISTOPAD TRANSFER', {
        counterparty_name: 'WRONA OSKAR',
        counterparty_account: 'PL20102018110000040204713634',
        bank_ref: 'O;7174',
      }),
    ]
    const stored = [
      row('2026-12-07', -2028.53, 'WYPŁATA LISTOPAD TRANSFER', 1, {
        counterparty_name: 'WRONA OSKAR',
        counterparty_account: 'PL20102018110000040204713634',
        bank_ref: 'O;7174',
      }),
    ]
    const r = pairExisting(ACC, file, stored, { near: 'all', sameDayByCount: true, misread: false })
    expect([...r.dup]).toEqual([1])
  })
})

describe('różnica salda Kupcy zakupy (8.12.2026)', () => {
  const mt940 = (d: string, a: number, title: string) =>
    row(d, a, title, 1, { counterparty_name: '˙˙', bank_ref: '6711292280291639' })
  it('płatność kartą z połączenia z bankiem 9 dni po dacie z MT940 to ta sama operacja', () => {
    const file = [tx('2026-06-20', -497.17, 'PRUSZCZ GDANSBP-PRUSZCZ 593 TAASPL CARD-PAYMENT', { bank_ref: 'O;792' })]
    const stored = [
      mt940(
        '2026-06-11',
        -497.17,
        '0000000049717985384352 0706 4569910004396508PRUSZCZ GDANSPL BP-PRUSZCZ593 TAAS V01006109774463676169611692102703 000000000',
      ),
    ]
    expect(pairExisting(ACC, file, stored, { near: 'all', sameDayByCount: true, misread: false }).dup.size).toBe(1)
  })
  it('okrągła kwota kartą w tym samym sklepie tydzień później to inna operacja', () => {
    const file = [tx('2026-06-20', -200, 'GDANSK ORLEN STACJA 4450 CARD-PAYMENT', { bank_ref: 'O;800' })]
    const stored = [mt940('2026-06-12', -200, 'Płatność kartą ORLEN STACJA NR 4450, GDANSK')]
    expect(pairExisting(ACC, file, stored, { near: 'all', sameDayByCount: true, misread: false }).dup.size).toBe(0)
  })
  it('płatność kartą w innym sklepie z tą samą kwotą 8 dni później to inna operacja', () => {
    const file = [tx('2026-06-20', -49.99, 'GDYNIA LIDL CARD-PAYMENT', { bank_ref: 'O;801' })]
    const stored = [mt940('2026-06-12', -49.99, 'Płatność kartą Leroy Merlin Gdansk I, Gdansk')]
    expect(pairExisting(ACC, file, stored, { near: 'all', sameDayByCount: true, misread: false }).dup.size).toBe(0)
  })
})

describe('ten sam plik wgrany dwa razy równocześnie', () => {
  const a = { id: 'b-1', created_at: '2026-12-05T10:58:53.726Z' }
  const b = { id: 'a-2', created_at: '2026-12-05T10:58:55.143Z' }
  it('późniejsze wgranie jest wycofywane, pierwsze zostaje', () => {
    expect(isLaterTwin(b, [a, b])).toBe(true)
    expect(isLaterTwin(a, [a, b])).toBe(false)
  })
  it('przy tym samym czasie wygrywa mniejsze id', () => {
    const c = { id: 'c', created_at: a.created_at }
    expect(isLaterTwin(c, [a, c])).toBe(true)
    expect(isLaterTwin(a, [a, c])).toBe(false)
  })
})

describe('daty przesunięte o 5–10 dni (połączenie z bankiem księguje później)', () => {
  it('wypłata z bankomatu (okrągła kwota) z historii rachunku i z połączenia 6 dni później', () => {
    const file = [tx('2026-12-05', -8000, 'Wypłata z bankomatu UL. SZCZESLIWA 3, GDANSK')]
    const stored = [row('2026-12-11', -8000, 'GDANSKUL. SZCZESLIWA 3PL CARD-ATM', 1, { bank_ref: 'O;1840' })]
    expect(pairExisting(ACC, file, stored, { near: 'all', misread: false }).dup.size).toBe(1)
  })
  it('odsetki i prowizja o tym samym opisie 5–6 dni później', () => {
    const file = [
      tx('2025-12-29', -3674.73, 'KAPITALIZACJA ODSETEK-OBCIĄŻENIE'),
      tx('2025-12-28', -18.48, 'PROW.OD NIEWYK.CZĘŚCI KREDYTU'),
    ]
    const stored = [
      row('2025-12-23', -3674.73, 'KAPITALIZACJA ODSETEK-OBCIĄŻENIE INTEREST', 1),
      row('2025-12-23', -18.48, 'PROW.OD NIEWYK.CZĘŚCI KREDYTU FEE', 1),
    ]
    expect(pairExisting(ACC, file, stored, { near: 'all', misread: false }).dup.size).toBe(2)
  })
  it('okrągły przelew z innym opisem 5 dni później to osobna operacja', () => {
    const file = [tx('2025-12-09', -21000, 'PRZELEW')]
    const stored = [row('2025-12-04', -21000, 'ZAPŁATA ZA FAKTURĘ', 1)]
    expect(pairExisting(ACC, file, stored, { near: 'all', misread: false }).dup.size).toBe(0)
  })
  it('dwie wypłaty z połączenia (różne numery „O;…”) to dwie operacje', () => {
    const t = tx('2026-12-02', -8000, 'GDANSKUL. SZCZESLIWA 3PL CARD-ATM', { bank_ref: 'O;1833' })
    expect(farTwin(t, { title: 'GDANSKUL. SZCZESLIWA 3PL CARD-ATM', bank_ref: 'O;1838' })).toBe(false)
    expect(farTwin(t, { title: 'Wypłata z bankomatu UL. SZCZESLIWA 3, GDANSK' })).toBe(true)
  })
})

describe('okres pobrany przez połączenie z bankiem', () => {
  it('operacje z pliku po dniu salda otwarcia są już w MiSK', () => {
    const file = [
      tx('2024-12-10', -50, 'A'),
      tx('2025-02-14', -4000, 'Wypłata z bankomatu UL. CIESZYNSKIEGO 36, GDANSK'),
      tx('2026-12-10', -20, 'B'),
    ]
    const res = pairExisting(ACC, file, [], { near: 'all', misread: false })
    const out = markCovered(res, file, { from: '2024-12-14', to: '2026-12-05' })
    expect([...out.dup]).toEqual([1])
    expect([...(out.covered ?? [])]).toEqual([1])
  })
})

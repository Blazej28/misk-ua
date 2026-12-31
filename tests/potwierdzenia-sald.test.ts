import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { settlementItems, type SettlementItem } from '@/lib/gl/settlements'
import {
  awaitingTooLong,
  compareBalance,
  defaultBalanceDate,
  inLegalWindow,
  isTradeAccount,
  partyBalances,
  stampLines,
  theirNet,
} from '@/lib/salda/core'
import { invoiceLines, type InvoiceDoc } from '@/lib/salda/invoice-lines'
import { balancePdf } from '@/lib/salda/pdf'

const doc = (o: Partial<InvoiceDoc>): InvoiceDoc => ({
  id: 'a',
  side: 'sale',
  number: 'FV/1',
  date: '2026-05-01',
  due: '2026-05-15',
  nip: '7010000005',
  name: 'Klient',
  gross: 1000,
  paidAmount: 0,
  paid: false,
  paidAt: null,
  ...o,
})
const net = (docs: InvoiceDoc[], pays: Parameters<typeof invoiceLines>[1] = [], on = '2026-12-31') =>
  partyBalances(settlementItems(invoiceLines(docs, pays).lines, on, { all: true }))[0]?.net

describe('saldo z faktur i zapłat', () => {
  it('liczy stan na dzień: zapłata po tym dniu jeszcze nie zmniejsza salda', () => {
    const d = [doc({ paid: true, paidAmount: 1000, paidAt: '2027-01-05' })]
    const p = [{ docId: 'a', date: '2027-01-05', amount: 1000 }]
    expect(net(d, p)).toBe(1000)
    expect(net(d, p, '2027-01-05')).toBe(0)
  })
  it('zapłata bez wpisu wpłaty (sam status) też się liczy', () => {
    expect(net([doc({ paid: true, paidAt: '2026-06-01' })])).toBe(0)
    expect(net([doc({ paidAmount: 400, paidAt: '2026-06-01' })])).toBe(600)
    expect(invoiceLines([doc({ paid: true })], []).undated).toBe(1)
  })
  it('korekta na minus zmniejsza fakturę, a zwrot zamyka korektę', () => {
    const kor = doc({ id: 'k', number: 'KOR/1', date: '2026-06-01', gross: -200, corrects: 'FV/1' })
    expect(net([doc({}), kor])).toBe(800)
    // zapłacono całość przed korektą: jesteśmy winni 200 zł, po zwrocie zero
    const paid = doc({ paid: true, paidAmount: 1000, paidAt: '2026-05-10' })
    expect(net([paid, kor])).toBe(-200)
    expect(net([paid, kor], [{ docId: 'k', date: '2026-06-10', amount: -200 }])).toBe(0)
  })
  it('korekta zapisana też jako „kompensata” na fakturze nie liczy się dwa razy', () => {
    const d = [doc({ paidAmount: 200 }), doc({ id: 'k', number: 'KOR/1', date: '2026-06-01', gross: -200 })]
    const p = [{ docId: 'a', date: '2026-06-01', amount: 200, method: 'compensation', note: 'Коригування KOR/1' }]
    expect(net(d, p)).toBe(800)
  })
  it('zakup to nasze zobowiązanie', () => {
    expect(net([doc({ side: 'purchase' })])).toBe(-1000)
    expect(net([doc({ side: 'purchase' })], [{ docId: 'a', date: '2026-06-01', amount: 300 }])).toBe(-700)
  })
})

describe('kto dostaje pismo', () => {
  const items = settlementItems(
    invoiceLines(
      [
        doc({ id: '1', nip: '1', name: 'Dłużnik' }),
        doc({ id: '2', nip: '2', name: 'Zapłacony duży', gross: 5000, paid: true, paidAt: '2026-06-01' }),
        doc({ id: '3', nip: '3', name: 'Zapłacony drobny', gross: 20, paid: true, paidAt: '2026-06-01' }),
        doc({ id: '4', nip: '4', name: 'Dostawca', side: 'purchase' }),
        doc({ id: '5', nip: null, name: 'Jan Nowak' }),
        doc({ id: '6', nip: '6', name: 'Львівська міська рада' }),
      ],
      [],
    ).lines,
    '2026-12-31',
    { all: true },
  )
  const by = Object.fromEntries(partyBalances(items).map(p => [p.name, p]))
  it('należności wysyłamy, zobowiązań nie, osoby bez NIP i urzędy sprawdzamy z dokumentami', () => {
    expect(by['Dłużnik'].group).toBe('wyslij')
    expect(by['Dostawca'].group).toBe('zobowiazania')
    expect(by['Jan Nowak'].group).toBe('dokumenty')
    expect(by['Львівська міська рада'].group).toBe('dokumenty')
  })
  it('saldo zerowe zalecamy tylko przy istotnych obrotach', () => {
    expect(by['Zapłacony duży']).toMatchObject({ group: 'zerowe', recommended: true })
    expect(by['Zapłacony drobny']).toMatchObject({ group: 'zerowe', recommended: false })
  })
  it('konta podatków, ZUS i pracowników nie wchodzą', () => {
    expect(['201', '202-1', '240'].every(isTradeAccount)).toBe(true)
    expect(['221', '229', '231', '130'].some(isTradeAccount)).toBe(false)
  })
})

describe('daty, porównanie i pieczątka', () => {
  it('dzień i okres ustawowy', () => {
    expect(defaultBalanceDate('2026-12-30')).toBe('2026-11-30')
    expect(defaultBalanceDate('2027-01-08')).toBe('2026-12-31')
    expect([inLegalWindow('2026-10-01'), inLegalWindow('2026-12-31'), inLegalWindow('2026-09-30')]).toEqual([
      true,
      true,
      false,
    ])
  })
  it('porównanie z kwotą z pisma kontrahenta', () => {
    expect(compareBalance(-1230, theirNet('we_owe', 1230)).agreed).toBe(true)
    expect(compareBalance(0, theirNet('zero', 0)).agreed).toBe(true)
    expect(compareBalance(-1000, theirNet('we_owe', 1230))).toEqual({ agreed: false, diff: -230 })
    expect(compareBalance(100, theirNet('we_owe', 100)).agreed).toBe(false)
  })
  it('„brak należności” tylko przy zgodnym saldzie zerowym', () => {
    const s = (agreed: boolean, net: number) =>
      stampLines({ agreed, net, onDate: '2026-12-31', verifiedAt: '2027-01-02', by: 'A', number: '1' }).result
    expect(s(true, 0)).toContain('БОРГІВ НЕМАЄ')
    expect(s(true, 5)).toBe('САЛЬДО ЗБІГАЄТЬСЯ')
    expect(s(false, 0)).toBe('САЛЬДО НЕ ЗБІГАЄТЬСЯ')
  })
  it('przypomnienie po 14 dniach', () => {
    const r = { status: 'sent', sent_at: '2026-12-01T10:00:00Z' }
    expect(awaitingTooLong(r, '2026-12-15')).toBe(false)
    expect(awaitingTooLong(r, '2026-12-16')).toBe(true)
    expect(awaitingTooLong({ ...r, status: 'agreed' }, '2026-12-31')).toBe(false)
  })
})

describe('pismo PDF', () => {
  const font = (n: string) => new Uint8Array(readFileSync(`lib/hr/contracts/fonts/LiberationSans-${n}.ttf`))
  const fonts = { regular: font('Regular'), bold: font('Bold') }
  const item = {
    doc: 'FV/1',
    docDate: '2026-05-01',
    dueDate: null,
    direction: 1,
    original: 10,
    remaining: 10,
  } as SettlementItem
  const letter = (o: object) =>
    balancePdf(
      {
        direction: 'out',
        number: 'PS/2026/001',
        from: { name: 'Zefir 🚀 sp. z o.o.', nip: '1234563218', address: 'ul. Testowa 1, 90-001 Łódź' },
        to: { name: 'Żółć i Spółka', nip: null, address: null },
        place: 'Łódź',
        date: '2026-12-30',
        onDate: '2026-11-30',
        receivable: 10,
        payable: 0,
        items: [item],
        source: 'faktury',
        verifiedBy: 'Anna',
        ...o,
      },
      fonts,
    )
  it('prośba i odpowiedź mieszczą się na stronie, długi wykaz przechodzi na następne', async () => {
    expect((await PDFDocument.load(await letter({}))).getPageCount()).toBe(1)
    expect((await PDFDocument.load(await letter({ direction: 'in', agreed: true, theirNet: 10 }))).getPageCount()).toBe(
      1,
    )
    const long = await PDFDocument.load(await letter({ items: Array(120).fill(item) }))
    expect(long.getPageCount()).toBeGreaterThan(2)
  })
})

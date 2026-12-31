import { describe, expect, it } from 'vitest'
import { chronological, findGroups, groupIndex, merchantKey, type HistoryTx } from '@/lib/bank/history-groups'

const tx = (id: string, amount: number, extra: Partial<HistoryTx> = {}): HistoryTx => ({
  id,
  booking_date: '2026-12-0' + (9 - Number(id.replace(/\D/g, '') || 0)),
  amount,
  matched_amount: 0,
  currency: 'PLN',
  counterparty_name: null,
  title: null,
  status: 'new',
  ...extra,
})

describe('merchantKey', () => {
  it('bierze sprzedawcę sprzed gwiazdki w płatności kartą', () => {
    expect(merchantKey({ title: 'DublinFACEBK *WBQ6YEE974IE CARD-PAYMENT', counterparty_name: null })).toBe(
      'DUBLINFACEBK',
    )
    expect(merchantKey({ title: 'cc@google.comGOOGLE *ADS5357686047IE CARD-PAYMENT', counterparty_name: null })).toBe(
      'CC@GOOGLE.COMGOOGLE',
    )
  })
  it('bez gwiazdki – kontrahent', () => {
    expect(merchantKey({ title: 'UDZIAŁ W TARGACH', counterparty_name: 'Hotele i Gastronomia' })).toBe(
      'HOTELE I GASTRONOMIA',
    )
  })
})

describe('findGroups', () => {
  it('rozpoznaje operacje rozliczone jedną fakturą', () => {
    const pay = { invoice_id: null, ksef_invoice_id: 'k1', amount: 20, number: 'FB-1', purchase: true }
    const groups = findGroups([
      tx('t1', -20, { status: 'matched', matched_amount: 20, payments: [pay] }),
      tx('t2', -5),
      tx('t3', -20, { status: 'matched', matched_amount: 20, payments: [pay] }),
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].txs.map(t => t.id)).toEqual(['t1', 't3'])
    expect(groups[0].sum).toBe(-40)
  })
  it('rozpoznaje ≥3 płatności kartą bez dokumentu u jednego sprzedawcy', () => {
    const fb = (id: string) => tx(id, -20, { title: `DublinFACEBK *${id}X974IE CARD-PAYMENT` })
    const idx = groupIndex([fb('t1'), tx('t2', -417.97, { title: 'ANTHROPIC.COM*CLAUDE' }), fb('t3'), fb('t4')])
    expect(idx.get('t2')).toBeUndefined()
    expect(idx.get('t1')?.merchant).toBe('DUBLINFACEBK')
    expect(idx.get('t4')?.txs).toHaveLength(3)
  })
  it('nie grupuje dwóch płatności ani operacji z dokumentem', () => {
    const fb = (id: string, docs = false) =>
      tx(id, -20, {
        title: 'DublinFACEBK *A CARD',
        docs: docs ? [{ id: 'd', document_type: 'receipt', name: null, counterparty: null, amount: 20 }] : [],
      })
    expect(findGroups([fb('t1'), fb('t2'), fb('t3', true)])).toHaveLength(0)
  })
})

describe('chronological', () => {
  it('układa od najnowszej, a ten sam dzień zostawia w kolejności z serwera', () => {
    const list = [
      { id: 'a', booking_date: '2026-11-25' },
      { id: 'b', booking_date: '2026-12-02' },
      { id: 'c', booking_date: '2026-12-02' },
      { id: 'd', booking_date: '2026-01-09' },
    ]
    expect(chronological(list).map(x => x.id)).toEqual(['b', 'c', 'a', 'd'])
  })
})

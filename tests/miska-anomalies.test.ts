import { describe, expect, it } from 'vitest'
import {
  collectAnomalies,
  findDuplicates,
  findNewAccounts,
  findUnusualAmounts,
  median,
  normName,
} from '@/lib/si-msk/anomalies-core'
import { localParts } from '@/lib/si-msk/reminders-core'
import { decodeBrief, encodeBrief } from '@/lib/si-msk/brief'

const p = (id: string, o: Partial<{ nip: string; name: string; no: string; date: string; gross: number }>) => ({
  id,
  seller_nip: o.nip ?? '1234567890',
  seller_name: o.name ?? 'ABC Sp. z o.o.',
  invoice_number: o.no ?? `FV/${id}`,
  issue_date: o.date ?? '2026-12-01',
  gross_amount: o.gross ?? 100,
  currency: 'PLN',
})

describe('MiSKa – nietypowe rzeczy', () => {
  it('normName pomija formę prawną', () => {
    expect(normName('ABC Sp. z o.o.')).toBe(normName('abc'))
  })
  it('median', () => {
    expect(median([1, 3, 2])).toBe(2)
    expect(median([1, 2, 3, 4])).toBe(2.5)
  })
  it('dubel: ten sam numer u dostawcy', () => {
    const d = findDuplicates(
      [p('a', { no: 'FV 12/2026' }), p('b', { no: 'FV12/2026', date: '2026-12-05' })],
      '2026-11-15',
    )
    expect(d).toHaveLength(1)
    expect(d[0].key).toBe('dup:a,b')
  })
  it('dubel: ta sama kwota i dzień, różne numery', () => {
    expect(findDuplicates([p('a', { gross: 250 }), p('b', { gross: 250 })], '2026-11-15')).toHaveLength(1)
  })
  it('brak dubla: stare faktury albo różni dostawcy', () => {
    expect(
      findDuplicates([p('a', { no: '1', date: '2026-01-01' }), p('b', { no: '1', date: '2026-01-02' })], '2026-11-15'),
    ).toHaveLength(0)
    expect(findDuplicates([p('a', { no: '1' }), p('b', { no: '1', nip: '9999999999' })], '2026-11-15')).toHaveLength(0)
  })
  it('nietypowa kwota tylko przy historii ≥ 4', () => {
    const hist = ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01'].map((d, i) =>
      p(`h${i}`, { date: d, gross: 200 }),
    )
    expect(findUnusualAmounts([...hist, p('x', { date: '2026-12-02', gross: 1500 })], '2026-11-15')).toHaveLength(1)
    expect(findUnusualAmounts([...hist, p('x', { date: '2026-12-02', gross: 500 })], '2026-11-15')).toHaveLength(0)
    expect(
      findUnusualAmounts([...hist.slice(0, 3), p('x', { date: '2026-12-02', gross: 5000 })], '2026-11-15'),
    ).toHaveLength(0)
  })
  it('nowy numer konta odbiorcy', () => {
    const t = (id: string, date: string, acc: string) => ({
      id,
      booking_date: date,
      amount: -500,
      counterparty_name: 'ABC sp. z o.o.',
      counterparty_account: acc,
    })
    const old = 'PL61109010140000071219812874'
    expect(
      findNewAccounts([t('1', '2026-10-01', old), t('2', '2026-12-03', 'PL27114020040000300201355387')], '2026-11-15'),
    ).toHaveLength(1)
    expect(findNewAccounts([t('1', '2026-10-01', old), t('2', '2026-12-03', old)], '2026-11-15')).toHaveLength(0)
    expect(findNewAccounts([t('2', '2026-12-03', old)], '2026-11-15')).toHaveLength(0)
  })
  it('„w porządku” ukrywa', () => {
    const purchases = [p('a', { no: '1' }), p('b', { no: '1' })]
    expect(collectAnomalies({ purchases, txs: [], since: '2026-11-15', dismissed: new Set(['dup:a,b']) })).toHaveLength(
      0,
    )
  })
})

describe('MiSKa – poranny brief', () => {
  it('localParts: dzień tygodnia i godzina w strefie', () => {
    const x = localParts(new Date('2026-12-14T07:05:00Z'), 'Europe/Warsaw')
    expect(x).toEqual({ date: '2026-12-14', hour: 8, weekday: 1 })
    expect(localParts(new Date('2026-12-13T23:30:00Z'), 'Europe/Kyiv').date).toBe('2026-12-14')
  })
  it('zapis stanu do „Cofnij”', () => {
    const s = { enabled: true, hour: 7, companyId: 'abc-123' }
    expect(decodeBrief(encodeBrief(s))).toEqual(s)
    expect(decodeBrief(encodeBrief({ enabled: false, hour: 8, companyId: null }))).toEqual({
      enabled: false,
      hour: 8,
      companyId: null,
    })
    expect(decodeBrief('x')).toBeNull()
  })
})

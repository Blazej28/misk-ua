import { describe, expect, it } from 'vitest'
import { linkCorrections, type KorRow, type LinkableRow, type OriginalRow } from '@/lib/invoicing/correction-links'

const NR = '9542901862-20261125-7F8A13000002-70'
const fv: LinkableRow = { id: 'imp', kind: 'VAT', source: 'ksef', ksef_number: NR, payment_status: 'unpaid' }
const korRow: LinkableRow = {
  id: 'kor',
  kind: 'KOR',
  source: 'app',
  ksef_number: 'K',
  corrected_ksef_number: NR,
  payment_status: 'unpaid',
}
const kor = (o: Partial<KorRow> = {}): KorRow => ({
  id: 'kor',
  number: 'KOR/1',
  issue_date: '2026-12-22',
  gross_total: '-4.20',
  ksef_status: 'accepted',
  corrected_invoice_id: null,
  corrected_ksef_number: NR,
  corrected_number: 'FV/25',
  corrected_issue_date: '2026-11-25',
  ...o,
})
const orig = (o: Partial<OriginalRow> = {}): OriginalRow => ({
  id: 'imp',
  source: 'ksef',
  number: 'FV/25',
  issue_date: '2026-11-25',
  ksef_number: NR,
  gross_total: 4.2,
  payment_status: 'unpaid',
  paid_amount: 0,
  ...o,
})

describe('powiązanie faktury z korektą', () => {
  it('korekta do zera: odnośniki w obie strony i nic do zapłaty', () => {
    const [a, b] = linkCorrections([fv, korRow], [kor()], [orig()])
    expect(a).toMatchObject({ corrections: [{ id: 'kor', number: 'KOR/1' }], corrected_to_zero: true })
    expect(b).toMatchObject({ correction_of: { id: 'imp', source: 'ksef', number: 'FV/25' }, corrected_to_zero: true })
  })

  it('korekta części kwoty: kwota po korektach, nadal do zapłaty', () => {
    const [a] = linkCorrections([fv], [kor({ gross_total: -1 }), kor({ id: 'k2', gross_total: -0.2 })], [orig()])
    expect(a.gross_after_corrections).toBe(3)
    expect(a.corrections).toHaveLength(2)
    expect(a.corrected_to_zero).toBeUndefined()
  })

  it('zapłacona faktura skorygowana do zera: zwrot zostaje do rozliczenia', () => {
    for (const o of [{ payment_status: 'paid' }, { payment_status: 'partial', paid_amount: 1 }]) {
      const rows = linkCorrections([fv, korRow], [kor()], [orig(o)])
      expect(rows.map(r => r.corrected_to_zero)).toEqual([undefined, undefined])
    }
  })

  it('korekta odrzucona przez KSeF nie zeruje faktury, korekta danych nie zmienia kwoty', () => {
    const [a] = linkCorrections([fv], [kor({ ksef_status: 'rejected' })], [orig()])
    expect(a.corrected_to_zero).toBeUndefined()
    expect(a.corrections).toHaveLength(1)
    const [b] = linkCorrections([fv], [kor({ gross_total: 0 })], [orig()])
    expect(b.gross_after_corrections).toBeUndefined()
  })

  it('faktura z MiSK wiąże się po id, a nie po numerze KSeF; brak faktury = sam numer', () => {
    const k = kor({ corrected_invoice_id: 'app1' })
    const [a, b, c] = linkCorrections(
      [{ id: 'app1', kind: 'VAT', source: 'app', ksef_number: NR }, fv, { ...korRow, corrected_invoice_id: 'app1' }],
      [k],
      [orig({ id: 'app1', source: 'app' })],
    )
    expect(a.corrected_to_zero).toBe(true)
    expect(b.corrections).toBeUndefined()
    expect(c.correction_of).toMatchObject({ id: 'app1', source: 'app' })
    const [d] = linkCorrections([korRow], [kor()], [])
    expect(d.correction_of).toMatchObject({ source: null, number: 'FV/25' })
  })
})

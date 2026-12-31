import { describe, expect, it } from 'vitest'
import {
  compareWzInvoice,
  matchInvoiceLines,
  splitAllocation,
  splitWzLine,
  suggestWzForInvoice,
  wholeInvoiceProject,
  wzAccrualByProject,
  wzLineNet,
  wzState,
} from '@/lib/purchases/wz-core'
import { PROJECT_KIND_LABEL, projectKindOf } from '@/lib/invoicing/project-kinds'

describe('MISK-004 – ten sam towar na kilka projektów', () => {
  it('pozycja faktury dzieli się między projekty po ilości z WZ', () => {
    const m = matchInvoiceLines(
      [{ line_no: 1, name: 'Cement CEM II 25 kg' }],
      [
        { name: 'Cement CEM II 25kg', project_id: 'A', quantity: 30 },
        { name: 'Cement CEM II 25kg', project_id: 'B', quantity: 10 },
      ],
    )
    expect(m[0].parts).toEqual([
      { project_id: 'A', share: 0.75 },
      { project_id: 'B', share: 0.25 },
    ])
    expect(wholeInvoiceProject(m)).toBeNull()
  })

  it('podział kwot pozycji faktury sumuje się do grosza', () => {
    let no = 20_000
    const rows = splitAllocation(
      { line_no: 1, quantity: '40', net_amount: 100.01, gross_amount: 123.01 },
      [
        { project_id: 'A', share: 0.6667 },
        { project_id: 'B', share: 0.3333 },
      ],
      () => ++no,
    )
    expect(rows.map(r => r.line_no)).toEqual([1, 20_001])
    expect(rows.reduce((s, r) => s + r.net_amount, 0)).toBeCloseTo(100.01, 2)
    expect(rows.reduce((s, r) => s + r.gross_amount, 0)).toBeCloseTo(123.01, 2)
    expect(rows.map(r => r.project_id)).toEqual(['A', 'B'])
  })

  it('pozycja WZ dzieli się procentowo (ilość i wartość)', () => {
    const parts = splitWzLine({ name: 'Płyta GK', quantity: '10', net_amount: '100', project_id: null }, [
      { project_id: 'A', percent: 70 },
      { project_id: 'B', percent: 30 },
    ])
    expect(parts.map(p => [p.project_id, p.quantity, p.net_amount])).toEqual([
      ['A', '7', '70'],
      ['B', '3', '30'],
    ])
    expect(splitWzLine({ name: 'x', quantity: '3', project_id: null }, [{ project_id: 'A', percent: 0 }])).toHaveLength(
      1,
    )
  })
})

describe('MISK-004 – porównanie faktury z WZ', () => {
  const invoice = {
    seller_nip: '5260250274',
    seller_name: 'Hurtownia Budowlana',
    net_amount: 1150,
    lines: [
      { line_no: 1, name: 'Cement CEM II 25 kg', quantity: '40', net_amount: 1000 },
      { line_no: 2, name: 'Transport', quantity: '1', net_amount: 150 },
    ],
  }
  it('zgodne ilości i wartości; transport tylko jako informacja', () => {
    const c = compareWzInvoice(invoice, [
      {
        number: 'WZ 1',
        supplier_nip: '526-025-02-74',
        supplier_name: null,
        lines: [{ name: 'Cement CEM II 25kg', quantity: 40, unit_price: 25 }],
      },
    ])
    expect(c.ok).toBe(true)
    expect(c.rows.find(r => r.invoice_line_no === 2)?.status).toBe('not_on_wz')
    expect(c.wz_net).toBe(1000)
  })
  it('kilka WZ na jednej fakturze: ilości się sumują', () => {
    const c = compareWzInvoice(invoice, [
      {
        number: 'WZ 1',
        supplier_nip: null,
        supplier_name: 'Hurtownia Budowlana sp. z o.o.',
        lines: [{ name: 'Cement CEM II 25kg', quantity: 25 }],
      },
      {
        number: 'WZ 2',
        supplier_nip: null,
        supplier_name: 'Hurtownia Budowlana',
        lines: [{ name: 'Cement CEM II 25kg', quantity: 15 }],
      },
    ])
    expect(c.ok).toBe(true)
    expect(c.rows[0].wz_qty).toBe(40)
  })
  it('wykrywa inną ilość, brak towaru na fakturze, inną wartość i innego dostawcę', () => {
    const c = compareWzInvoice(invoice, [
      {
        number: 'WZ 3',
        supplier_nip: '1111111111',
        supplier_name: null,
        lines: [
          { name: 'Cement CEM II 25kg', quantity: 38 },
          { name: 'Pręt żebrowany fi 12', quantity: 100 },
        ],
      },
    ])
    expect(c.ok).toBe(false)
    expect(c.issues.map(i => i.code).sort()).toEqual(['missing_on_invoice', 'qty', 'supplier_nip'])
    const v = compareWzInvoice(invoice, [
      {
        number: 'WZ 4',
        supplier_nip: null,
        supplier_name: null,
        lines: [{ name: 'Cement CEM II 25kg', quantity: 40, net_amount: 900 }],
      },
    ])
    expect(v.issues.map(i => i.code)).toEqual(['value'])
  })
})

describe('MISK-004 – propozycje WZ bez numeru na fakturze', () => {
  const inv = {
    seller_nip: '5260250274',
    seller_name: 'Hurtownia',
    issue_date: '2026-12-05',
    net_amount: 1150,
    lines: [{ name: 'Cement CEM II 25 kg' }, { name: 'Transport' }],
  }
  it('ten sam dostawca, towar i data → propozycja; inny NIP albo za stara WZ → nie', () => {
    const s = suggestWzForInvoice(inv, [
      {
        id: '1',
        number: 'WZ 1',
        issue_date: '2026-12-01',
        supplier_nip: '5260250274',
        supplier_name: null,
        lines: [{ name: 'Cement CEM II 25kg', quantity: 40, unit_price: 25 }],
      },
      {
        id: '2',
        number: 'WZ 2',
        issue_date: '2026-12-01',
        supplier_nip: '1111111111',
        supplier_name: null,
        lines: [{ name: 'Cement CEM II 25kg', quantity: 40 }],
      },
      {
        id: '3',
        number: 'WZ 3',
        issue_date: '2026-08-01',
        supplier_nip: '5260250274',
        supplier_name: null,
        lines: [{ name: 'Cement CEM II 25kg', quantity: 40 }],
      },
      {
        id: '4',
        number: 'WZ 4',
        issue_date: '2026-12-02',
        supplier_nip: '5260250274',
        supplier_name: null,
        lines: [{ name: 'Cement CEM II 25kg', quantity: 400, unit_price: 25 }],
      },
    ])
    expect(s.map(x => x.id)).toEqual(['1'])
    expect(s[0].reasons).toEqual(['supplier', 'lines', 'date', 'value'])
  })
})

describe('MISK-004 – rejestr i brak podwójnego kosztu', () => {
  it('stan WZ: nierozliczona, do zatwierdzenia, rozliczona', () => {
    expect(wzState({ invoice_id: null })).toBe('open')
    expect(wzState({ invoice_id: 'f', invoice: { wz_status: 'proposed' } })).toBe('to_approve')
    expect(wzState({ invoice_id: 'f', invoice: { wz_status: 'approved' } })).toBe('settled')
  })
  it('koszt „czeka na fakturę” liczy tylko WZ bez faktury', () => {
    const m = wzAccrualByProject([
      { project_id: 'A', quantity: 10, unit_price: 5, invoice_id: null },
      { project_id: 'A', quantity: 2, net_amount: 7.5, invoice_id: null },
      { project_id: 'A', quantity: 3, invoice_id: null },
      { project_id: 'A', quantity: 100, unit_price: 5, invoice_id: 'faktura' },
      { project_id: null, quantity: 1, unit_price: 1, invoice_id: null },
    ])
    expect(m.get('A')).toEqual({ net: 57.5, lines: 3, unpriced: 1 })
    expect(wzLineNet({ quantity: '2,5', unit_price: '4' })).toBe(10)
  })
  it('rodzaje projektów', () => {
    expect(projectKindOf('site')).toBe('site')
    expect(projectKindOf('x')).toBe('project')
    expect(PROJECT_KIND_LABEL.cost_center).toBe('Centrum kosztów')
  })
})

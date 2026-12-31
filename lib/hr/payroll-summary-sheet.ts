/**
 * Układ „Listy płac zbiorczej” jako siatka wierszy – ten sam dla wydruku (HTML/PDF) i pliku Excel.
 * Kolumny: Lp. | Pracownik, lista, stawka | Element wypłaty | Opodat. | Nieopodat. | Skł. ubezp. (E, R, C, PPK)
 * | Skł. płatnika (E, R, W, FP, FGŚP, FEP, PPK) | Zal. pod., Zdrow., Koszty, Ulga | Do wypłaty (Suma, ROR, Got.).
 */
import type { PayrollSummary, SummaryItem } from './payroll-summary'
import type { XCell } from '@/lib/export/xlsx-write'

export type RowKind =
  | 'company'
  | 'title'
  | 'head'
  | 'person'
  | 'item-first'
  | 'item'
  | 'item-last'
  | 'person-sum'
  | 'gap'
  | 'total-head'
  | 'total'
  | 'sign'
export interface SheetRow {
  kind: RowKind
  cells: XCell[]
}

export const SUMMARY_COLUMNS = 13
export const SUMMARY_WIDTHS = [5, 32, 28, 12, 11, 7, 11, 7, 11, 7, 11, 7, 12]

export interface SummaryHeader {
  company: string
  addressLines: string[]
  regon?: string | null
  nip?: string | null
  periodLabel: string
  listNames: string[]
  printedBy?: string | null
  printedAt: string
}

const b = (v: string | number) => ({ v, bold: true })
const row = (kind: RowKind, cells: XCell[]): SheetRow => ({ kind, cells })
const TYPE_LABEL: Record<string, string> = {
  employment_contract: 'umowa o pracę',
  civil_law: 'umowa zlecenie',
  task_order: 'umowa o dzieło',
  b2b: 'B2B',
}

function itemRows(it: SummaryItem, lp: number | null, name: string | null): SheetRow[] {
  const els: XCell[][] = it.elements.map(e => [e.label, e.taxable, e.nontaxable || 0])
  els.push([b('Suma:'), b(it.taxable), b(it.nontaxable)])
  const d = it.detailed
  const listLine = [it.listName, it.contractNumber].filter(Boolean).join(' · ') || TYPE_LABEL[it.contractType] || ''
  // kolejna umowa tej samej osoby: bez nazwiska, lista od pierwszego wiersza
  const left: XCell[][] = name
    ? [
        [lp !== null ? `${lp}.` : '', b(name)],
        ['', listLine],
        ['', it.rate ?? ''],
      ]
    : [
        ['', listLine],
        ['', it.rate ?? ''],
      ]
  const emp: XCell[][] = [
    ['E', d ? it.employee.e : null],
    ['R', d ? it.employee.r : null],
    ['C', d ? it.employee.c : null],
    [b('Razem'), b(it.employee.sum)],
    ['PPK P', it.ppk.employeeBasic],
    ['PPK D', it.ppk.employeeExtra],
  ]
  const pay: XCell[][] = [
    ['E', d ? it.payer.e : null],
    ['R', d ? it.payer.r : null],
    ['W', d ? it.payer.w : null],
    ['FP', d ? it.payer.fp : null],
    ['FGŚP', d ? it.payer.fgsp : null],
    ['FEP', d ? it.payer.fep : null],
    [b('Razem'), b(it.payer.sum)],
    ['PPK P', it.ppk.employerBasic],
    ['PPK D', it.ppk.employerExtra],
  ]
  const tax: XCell[][] = [
    ['Zal.', it.pit],
    ['Zdr.', it.health],
    ['K', it.costs],
    ['U', it.reduction],
  ]
  const pay2: XCell[][] = [[b('Suma:'), b(it.net)], ['ROR:', it.bank], ['Got.:', it.cash], [], [], ['Podpis', '']]
  const h = Math.max(els.length, left.length, emp.length, pay.length, tax.length, pay2.length)
  const out: SheetRow[] = []
  for (let i = 0; i < h; i++) {
    const l = left[i] ?? ['', '']
    const e = els[i] ?? ['', '', '']
    const em = emp[i] ?? ['', '']
    const p = pay[i] ?? ['', '']
    const t = tax[i] ?? ['', '']
    const w = pay2[i] ?? ['', '']
    out.push(
      row(i === 0 ? 'item-first' : i === h - 1 ? 'item-last' : 'item', [
        l[0],
        l[1],
        e[0],
        e[1],
        e[2],
        em[0],
        em[1],
        p[0],
        p[1],
        t[0],
        t[1],
        w[0],
        w[1],
      ]),
    )
  }
  return out
}

export function buildSummarySheet(s: PayrollSummary, h: SummaryHeader): SheetRow[] {
  const rows: SheetRow[] = []
  rows.push(row('company', [b(h.company)]))
  for (const a of h.addressLines.filter(Boolean)) rows.push(row('company', [a]))
  if (h.regon) rows.push(row('company', [`Regon: ${h.regon}`]))
  if (h.nip) rows.push(row('company', [`NIP: ${h.nip}`]))
  rows.push(row('title', [b('Lista płac zbiorcza')]))
  rows.push(row('company', [`Okres: ${h.periodLabel}`]))
  if (h.listNames.length) rows.push(row('company', [`Listy: ${h.listNames.join(', ')}`]))
  rows.push(row('gap', []))
  rows.push(
    row('head', [
      b('Lp.'),
      b('Pracownik / lista / stawka *'),
      b('Elementy wypłaty'),
      b('Opodat.'),
      b('Nieopodat.'),
      b('Skł. ubezp.'),
      '',
      b('Skł. płatnika'),
      '',
      b('Zal. pod., Zdrow., Koszty, Ulga pod.'),
      '',
      b('Do wypłaty'),
      '',
    ]),
  )

  for (const p of s.people) {
    p.items.forEach((it, i) => rows.push(...itemRows(it, i === 0 ? p.lp : null, i === 0 ? p.name : null)))
    if (p.items.length > 1) {
      rows.push(
        row('person-sum', [
          '',
          '',
          b('Podsumowanie:'),
          b(p.taxable),
          b(p.nontaxable),
          '',
          '',
          '',
          '',
          '',
          '',
          b('Suma:'),
          b(p.net),
        ]),
      )
      rows.push(row('person-sum', ['', '', '', '', '', '', '', '', '', '', '', 'ROR:', p.bank]))
      rows.push(row('person-sum', ['', '', '', '', '', '', '', '', '', '', '', 'Got.:', p.cash]))
    }
  }

  const t = s.totals
  rows.push(row('gap', []))
  rows.push(row('title', [b('Podsumowanie')]))
  rows.push(
    row('total-head', [
      '',
      '',
      '',
      b('Elementy opodat.'),
      b('Elementy nieopodat.'),
      b('Suma składek'),
      '',
      '',
      '',
      b('Zal. podat., Zdrow., Koszty, Ulga pod.'),
      '',
      b('Suma wypłat'),
    ]),
  )
  const d = t.notDetailed === 0
  const tl: XCell[][] = [
    ['Wynagrodzenia', t.wages.taxable, t.wages.nontaxable],
    ['Zasiłki i wynagrodzenie chorobowe', t.benefits.taxable, t.benefits.nontaxable],
    [b('Razem'), b(t.taxable), b(t.nontaxable)],
  ]
  const te: XCell[][] = [
    ['E', d ? t.employee.e : null],
    ['R', d ? t.employee.r : null],
    ['C', d ? t.employee.c : null],
    [b('Razem'), b(t.employee.sum)],
    ['PPK P', t.ppk.employeeBasic],
    ['PPK D', t.ppk.employeeExtra],
  ]
  const tp: XCell[][] = [
    ['E', d ? t.payer.e : null],
    ['R', d ? t.payer.r : null],
    ['W', d ? t.payer.w : null],
    ['FP', d ? t.payer.fp : null],
    ['FGŚP', d ? t.payer.fgsp : null],
    ['FEP', d ? t.payer.fep : null],
    [b('Razem'), b(t.payer.sum)],
    ['PPK P', t.ppk.employerBasic],
    ['PPK D', t.ppk.employerExtra],
  ]
  const tt: XCell[][] = [
    ['Zal.', t.pit],
    ['Zdr.', t.health],
    ['K', t.costs],
    ['U', t.reduction],
  ]
  const tw: XCell[][] = [
    [b('Suma:'), b(t.net)],
    ['ROR:', t.bank],
    ['Got.:', t.cash],
  ]
  for (let i = 0; i < 9; i++) {
    const a = tl[i] ?? ['', '', '']
    const e = te[i] ?? ['', '']
    const p = tp[i] ?? ['', '']
    const x = tt[i] ?? ['', '']
    const w = tw[i] ?? ['', '']
    rows.push(row('total', ['', a[0], '', a[1], a[2], e[0], e[1], p[0], p[1], x[0], x[1], w[0], w[1]]))
  }
  if (t.notDetailed)
    rows.push(
      row('company', [
        `Uwaga: ${t.notDetailed} poz. bez rozbicia składek na E, R, C (lista wgrana od księgowej albo naliczona wcześniej) – widać tylko sumy. „Nalicz ponownie” na liście płac uzupełni rozbicie.`,
      ]),
    )
  rows.push(row('gap', []))
  rows.push(row('sign', ['', 'Sprawdzono pod względem merytorycznym:', '', '', '', '', '', '', '', 'Data i podpis']))
  rows.push(
    row('sign', ['', 'Sprawdzono pod względem formalnym i rachunkowym:', '', '', '', '', '', '', '', 'Data i podpis']),
  )
  rows.push(row('sign', ['', b('Zatwierdzono na kwotę:')]))
  rows.push(row('sign', ['', 'Opodatkowane:', '', t.taxable]))
  rows.push(row('sign', ['', 'Nieopodatkowane:', '', t.nontaxable]))
  rows.push(row('sign', ['', b('Do wypłaty:'), '', b(t.net)]))
  rows.push(row('sign', ['', `Słownie: ${t.words}`]))
  rows.push(row('gap', []))
  rows.push(row('sign', ['', 'Data', '', '', 'Główny księgowy', '', '', '', '', 'Kierownik jednostki']))
  rows.push(row('gap', []))
  rows.push(
    row('company', [
      `* stawka z umowy aktualna na ostatni dzień okresu. Wydrukowano ${h.printedAt} w programie MiSK${h.printedBy ? ` · Wydrukował(a): ${h.printedBy}` : ''}`,
    ]),
  )
  return rows
}

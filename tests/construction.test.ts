import { describe, it, expect } from 'vitest'
import {
  cashflowSeries,
  cleanDiaryInput,
  diaryKindFromText,
  findBudgetLine,
  isBudgetQuestion,
  isDiaryText,
  monthsBetween,
  newAlerts,
  profitability,
  projectAlerts,
  projectCash,
  toCsv,
  type ProjectMoney,
} from '@/lib/construction/core'
import { computeBudget, type BudgetLine, type CostEntry } from '@/lib/invoicing/project-budget-core'
import { BUDGET_CONTEXT } from '@/lib/construction/texts'
import { normalizeText } from '@/lib/whatsapp/router'

const line = (p: Partial<BudgetLine>): BudgetLine => ({
  id: p.id ?? 'l',
  project_id: 'p',
  name: p.name ?? 'Pozycja',
  source: p.source ?? 'manual',
  category_id: p.category_id ?? null,
  scope_id: null,
  planned_amount: p.planned_amount ?? 0,
  actual_manual: p.actual_manual ?? null,
  sale_amount: null,
  quantity: null,
  unit: null,
  offer_id: null,
  sort_order: p.sort_order ?? 0,
  notes: null,
  start_date: p.start_date ?? null,
  end_date: p.end_date ?? null,
  progress_pct: p.progress_pct ?? 0,
})
const cost = (key: string, net: number, category_id: string | null = null, date = '2026-11-10'): CostEntry => ({
  key,
  kind: 'invoice',
  net,
  category_id,
  scope_id: null,
  label: key,
  date,
})

const money = (p: Partial<ProjectMoney>): ProjectMoney => ({
  plannedCost: 100000,
  actualCost: 50000,
  forecastCost: 100000,
  revenuePlan: 150000,
  revenueActual: 60000,
  received: 60000,
  receivable: 0,
  costsPaid: 50000,
  costsUnpaid: 0,
  ...p,
})

describe('przypinanie kosztów do pozycji budżetu', () => {
  it('przypięty koszt liczy się tylko w swojej pozycji, także w pozycji ręcznej', () => {
    const lines = [
      line({ id: 'a', name: 'Materiały', source: 'category', category_id: 'c1', planned_amount: 1000 }),
      line({ id: 'b', name: 'Elektryka', planned_amount: 500, actual_manual: 100 }),
    ]
    const r = computeBudget(
      lines,
      [cost('inv:1', 300, 'c1'), cost('inv:2', 200, 'c1')],
      0,
      '2026-12-01',
      new Map([['inv:2', 'b']]),
    )
    const a = r.rows.find(x => x.id === 'a')!
    const b = r.rows.find(x => x.id === 'b')!
    expect(a.actual).toBe(300)
    expect(b.actual).toBe(300)
    expect(b.entries.find(e => e.key === 'inv:2')?.assigned).toBe(true)
    expect(r.unassigned.total).toBe(0)
  })
  it('przypięcie do nieistniejącej pozycji = zwykła reguła', () => {
    const r = computeBudget(
      [line({ id: 'a', planned_amount: 10 })],
      [cost('inv:1', 5)],
      0,
      '2026-12-01',
      new Map([['inv:1', 'x']]),
    )
    expect(r.unassigned.total).toBe(5)
  })
})

describe('dziennik budowy – rozpoznanie wiadomości', () => {
  it('podpis „dziennik” / „z budowy” kieruje do dziennika, zwykła faktura nie', () => {
    expect(isDiaryText(normalizeText('Журнал Липовий – залито перекриття'))).toBe(true)
    expect(isDiaryText(normalizeText('фото з будови Липовий'))).toBe(true)
    expect(isDiaryText(normalizeText('рахунок за матеріали'))).toBe(false)
  })
  it('rodzaj wpisu z treści', () => {
    expect(diaryKindFromText(normalizeText('журнал: дефект на даху'), true)).toBe('problem')
    expect(diaryKindFromText(normalizeText('журнал поставка арматури'), true)).toBe('delivery')
    expect(diaryKindFromText(normalizeText('журнал приймання армування технаглядом'), true)).toBe('inspection')
    expect(diaryKindFromText(normalizeText('журнал перекриття'), true)).toBe('progress')
    expect(diaryKindFromText(normalizeText('журнал перекриття'), false)).toBe('note')
  })
  it('formularz: data z przyszłości → dziś, brak treści i plików → null', () => {
    expect(cleanDiaryInput({ text: '' }, '2026-12-12', 0)).toBeNull()
    expect(cleanDiaryInput({ text: 'x', entry_date: '2027-01-01' }, '2026-12-12')?.entry_date).toBe('2026-12-12')
    expect(cleanDiaryInput({}, '2026-12-12', 2)?.kind).toBe('progress')
  })
})

describe('pytanie o budżet', () => {
  it('„ile zostało na elektrykę w budżecie” – tak; „ile zostało VAT do zapłaty” – nie', () => {
    const q = normalizeText('Скільки залишилось на електрику в бюджеті Липовий?')
    expect(isBudgetQuestion(q) && BUDGET_CONTEXT.test(q)).toBe(true)
    const t = normalizeText('скільки залишилось ПДВ до сплати')
    expect(isBudgetQuestion(t) && BUDGET_CONTEXT.test(t)).toBe(false)
  })
  it('pozycja z pytania (odmiana), remis = brak', () => {
    const lines = [
      { id: '1', name: 'Електромонтажні роботи' },
      { id: '2', name: 'Каркас будівлі' },
      { id: '3', name: 'Дах і покрівля' },
    ]
    expect(findBudgetLine('скільки залишилось на електромонтаж', lines)?.id).toBe('1')
    expect(findBudgetLine('скільки залишилось на дах', lines)?.id).toBe('3')
    expect(findBudgetLine('скільки залишилось у бюджеті Липовий', lines, ['Липовий'])).toBeNull()
  })
})

describe('gotówka, opłacalność i ostrzeżenia', () => {
  it('zysk, marża, ROI i ROI roczne', () => {
    const p = profitability(150000, 100000, 0, 12)
    expect(p.profit).toBe(50000)
    expect(p.margin).toBe(33.33)
    expect(p.roi).toBe(50)
    expect(p.roiYear).toBe(50)
    expect(profitability(null, 100).roi).toBeNull()
    expect(monthsBetween('2026-01-01', '2026-12-31')).toBe(12)
  })
  it('luka gotówki do końca projektu', () => {
    const c = projectCash(
      money({
        received: 20000,
        costsPaid: 50000,
        revenuePlan: 100000,
        revenueActual: 20000,
        forecastCost: 130000,
        actualCost: 50000,
      }),
    )
    expect(c.now).toBe(-30000)
    expect(c.end).toBe(-30000)
  })
  it('ostrzeżenia: prognoza ponad budżet, opóźnienie, strata', () => {
    const a = projectAlerts(
      money({ forecastCost: 160000 }),
      [{ name: 'Dach', over: true, timing: 'late', planned_amount: 10 }],
      { end_date: '2026-11-30', status: 'active' },
      '2026-12-12',
    )
    const codes = a.map(x => x.code)
    expect(codes).toEqual(
      expect.arrayContaining(['over_forecast', 'line_over', 'late', 'project_late', 'loss', 'cash_gap']),
    )
    expect(a.find(x => x.code === 'over_forecast')?.level).toBe('danger')
    expect(projectAlerts(money({}), [], {}, '2026-12-12')).toEqual([])
  })
  it('powiadomienie tylko o nowych ostrzeżeniach', () => {
    const a = projectAlerts(money({ forecastCost: 105000 }), [], {}, '2026-12-12')
    expect(newAlerts([], a)).toHaveLength(1)
    expect(
      newAlerts(
        a.map(x => x.key),
        a,
      ),
    ).toHaveLength(0)
  })
})

describe('cashflow i CSV', () => {
  it('plan i rzeczywistość narastająco po miesiącach', () => {
    const s = cashflowSeries(
      [{ planned_amount: 1000, start_date: '2026-10-01', end_date: '2026-11-30' }],
      [{ net: 400, date: '2026-10-15' }],
      [{ net: 1500, date: '2026-11-20' }],
      2000,
      { start_date: '2026-10-01', end_date: '2026-11-30' },
      '2026-11-25',
    )
    expect(s.map(p => p.month)).toEqual(['2026-10', '2026-11'])
    expect(s[1].plan).toBe(1000)
    expect(s[0].actual).toBe(-400)
    expect(s[1].actual).toBe(1100)
  })
  it('CSV: średnik, BOM, ochrona przed formułami', () => {
    const c = toCsv([['a;b', '=SUMA(1)', 1.5]])
    expect(c.startsWith('﻿')).toBe(true)
    expect(c).toContain('"a;b"')
    expect(c).toContain("'=SUMA(1)")
    expect(c).toContain('1,5')
  })
})

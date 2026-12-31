import { IS_UA } from '@/lib/country'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { moduleFlags, moduleForPath, MODULE_PARENT } from '@/lib/modules'
import { ACCOUNTANT_HIDDEN_MODULES } from '@/lib/auth/accountant-hidden'
import {
  agencyReminders,
  foreignerCheck,
  hiringBlocked,
  isStale,
  limitDate,
  limits,
  NO_SETTINGS,
  orderMissing,
  splitName,
  workerProblems,
  yearReport,
  type AgencyWorker,
  type Order,
  type Placement,
  board,
  clashes,
  hourCost,
  monday,
  placementToEnd,
  placementWarnings,
  type AgencyData,
} from '@/lib/work-agency/core'
import {
  allowedDays,
  fullTime,
  orderRates,
  parsePasted,
  payrollRows,
  settle,
  spread,
  takeBack,
} from '@/lib/work-agency/hours'
import { mergeIntoMonth, normalizeRows } from '@/lib/hr/timesheets/core'
import { keyMatches } from '@/lib/work-agency/site-server'
import { agencyProjects, byProject, orderLabel, projectState } from '@/lib/work-agency/projects'
import type { AgencyProject } from '@/lib/work-agency/core'

const today = '2026-12-30'
const person = (citizenship: string | null, stay_basis: string | null = null) => ({ citizenship, stay_basis })
const order = (o: Partial<Order> = {}): Order => ({
  id: 'o1',
  company_id: 'f',
  client_name: 'Magazyn Sp. z o.o.',
  client_nip: null,
  contact_name: null,
  phone: null,
  email: null,
  service: 'temp',
  job: 'Magazynier',
  city: null,
  headcount: 3,
  start_date: null,
  end_date: null,
  worker_rate: null,
  client_rate: null,
  terms_on: null,
  project_id: null,
  employer_pct: null,
  extra_cost: null,
  status: 'active',
  notes: null,
  ...o,
})
const place = (start_date: string, end_date: string | null = null, p: Partial<Placement> = {}): Placement => ({
  id: `${start_date}`,
  company_id: 'f',
  order_id: 'o1',
  worker_id: 'w1',
  start_date,
  end_date,
  ...p,
})
const worker: AgencyWorker = {
  id: 'w1',
  first_name: 'Anna',
  last_name: 'Testowa',
  phone: null,
  active: true,
  citizenship: 'PL',
  stay_basis: null,
  stay_valid_until: null,
  work_basis: null,
  work_valid_until: null,
  medical_exam_valid_until: '2027-12-01',
  contract_end: null,
  contract_sign_status: 'scanned',
  documents: 1,
}

describe('cudzoziemcy a wpis do KRAZ', () => {
  it('Polak i obywatel UE bez ostrzeżenia, brak obywatelstwa do uzupełnienia', () => {
    expect(foreignerCheck(person('PL'), NO_SETTINGS, today).level).toBe('ok')
    expect(foreignerCheck(person('SK'), NO_SETTINGS, today).level).toBe('ok')
    expect(foreignerCheck(person(null), NO_SETTINGS, today).level).toBe('info')
  })
  it('2 lata od wpisu, potem zmiana wpisu', () => {
    const s = { ...NO_SETTINGS, kraz_date: '2026-06-15' }
    expect(foreignerCheck(person('GE'), s, today)).toMatchObject({
      level: 'stop',
      text: expect.stringContaining('15.06.2028'),
    })
    expect(foreignerCheck(person('GE'), { ...s, kraz_date: '2024-01-01' }, today).text).toContain('zmianę wpisu')
    expect(foreignerCheck(person('GE'), { ...s, foreigners_from: '2026-12-01' }, today).level).toBe('ok')
  })
  it('Ukraina na powiadomieniu, blokada i wyłączone ostrzeżenia', () => {
    expect(foreignerCheck(person('UA', 'ukr'), NO_SETTINGS, today).level).toBe('info')
    const c = foreignerCheck(person('GE'), NO_SETTINGS, today)
    expect(hiringBlocked(c, NO_SETTINGS)).toBe(false)
    expect(hiringBlocked(c, { ...NO_SETTINGS, foreigners_mode: 'block' })).toBe(true)
    expect(foreignerCheck(person('GE'), { ...NO_SETTINGS, foreigners_mode: 'off' }, today).level).toBe('ok')
  })
})

describe('limit 18 miesięcy', () => {
  it('bez przerwy: pełne 18 miesięcy', () => {
    expect(limitDate([place('2026-01-01')])).toBe('2027-06-30')
    expect(limitDate([])).toBeNull()
  })
  it('wcześniejszy okres skraca limit, a okres sprzed 36 miesięcy nie', () => {
    const l = limitDate([place('2025-01-01', '2025-12-31'), place('2026-07-01')])!
    expect(l > '2026-12-01' && l < '2027-01-05').toBe(true)
    expect(limitDate([place('2020-01-01', '2021-06-30'), place('2026-01-01')])).toBe('2027-06-30')
  })
  it('ta sama firma po NIP, rekrutacja się nie liczy', () => {
    const orders = [
      order({ id: 'a', client_nip: '1234563218' }),
      order({ id: 'b', client_name: 'Inna nazwa', client_nip: '123-456-32-18' }),
      order({ id: 'c', client_name: 'Rekrutacja', service: 'recruitment' }),
    ]
    const rows = limits(
      [
        place('2025-07-01', '2026-06-30', { order_id: 'a' }),
        place('2026-07-01', null, { order_id: 'b' }),
        place('2026-01-01', null, { order_id: 'c' }),
      ],
      orders,
      today,
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ limit: '2026-12-31', open: true, soon: true, exceeded: false })
  })
})

describe('informacja roczna i przypomnienia', () => {
  it.skipIf(IS_UA)('za poprzedni rok do 31 stycznia', () => {
    const s = { ...NO_SETTINGS, kraz_date: '2026-03-01' }
    const r = yearReport(s, [place('2026-05-01')], [order()], [{ id: 'w1', citizenship: 'UA' }], '2027-01-10')
    expect(r).toMatchObject({ year: 2026, due: '2027-01-31', state: 'todo', people: 1, foreigners: 1, clients: 1 })
    expect(yearReport({ ...s, report_year: 2026 }, [], [], [], '2027-01-10').state).toBe('done')
    expect(yearReport(s, [], [], [], '2027-02-01').state).toBe('overdue')
    expect(yearReport(s, [], [], [], today).state).toBe('none')
  })
  it('przypomina o limicie z nazwiskiem i firmą', () => {
    const d = { settings: NO_SETTINGS, placements: [place('2025-07-10')], orders: [order()], workers: [worker] }
    const r = agencyReminders(d, 'f', today)
    expect(r.some(x => x.title.includes('Anna Testowa') && x.body.includes('Magazyn Sp. z o.o.'))).toBe(true)
  })
})

it('braki w dokumentach i zamówieniu, stare zgłoszenia, imię i nazwisko', () => {
  expect(workerProblems(worker, today)).toEqual([])
  expect(workerProblems({ ...worker, contract_sign_status: null, citizenship: 'GE' }, today)).toEqual([
    'brak umowy',
    'brak podstawy pobytu',
    'brak podstawy pracy',
  ])
  expect(orderMissing(order())).toContain('data pisemnych uzgodnień z firmą')
  expect(isStale({ stage: 'new', updated_at: '2025-12-01T00:00:00Z' }, today)).toBe(true)
  expect(isStale({ stage: 'hired', updated_at: '2025-12-01T00:00:00Z' }, today)).toBe(false)
  expect(splitName('Jan Maria Kowalski')).toEqual({ first_name: 'Jan Maria', last_name: 'Kowalski' })
})

it.skipIf(IS_UA)('moduł: ścieżka, zależność od Kadr, ukryty dla księgowej, opisany w polityce', () => {
  expect(moduleForPath('/agencja-pracy')).toBe('work_agency')
  expect(MODULE_PARENT.work_agency).toBe('hr')
  expect(moduleFlags(['hr']).work_agency).toBe(false)
  expect(ACCOUNTANT_HIDDEN_MODULES).toContain('work_agency')
  for (const f of ['app/polityka-prywatnosci/page.tsx', 'app/umowa-powierzenia/page.tsx'])
    expect(readFileSync(f, 'utf8')).toContain('Agencja pracy')
})

describe('koszt godziny, przenoszenie i tablica', () => {
  const data = (d: Partial<AgencyData>): AgencyData => ({
    settings: NO_SETTINGS,
    candidates: [],
    orders: [],
    placements: [],
    workers: [worker],
    projects: [],
    documents: [],
    agency: 'first',
    agencies: [{ key: 'first', name: 'Agencja' }],
    rest: { orders: [], placements: [] },
    brand: { name: 'Agencja', company: 'Firma sp. z o.o.', logo: null },
    only: false,
    role: null,
    submitted: 0,
    ...d,
  })
  it('pełny koszt godziny ze składkami i dopłatą', () => {
    expect(hourCost(order({ worker_rate: 34, client_rate: 48, extra_cost: 1.5 }))).toEqual({
      worker: 34,
      employer: 6.96,
      extra: 1.5,
      total: 42.46,
      left: 5.54,
      margin: 11.5,
    })
    expect(hourCost(order({ worker_rate: 34, employer_pct: 0 }))).toMatchObject({ total: 34, left: null })
    expect(hourCost(order())).toBeNull()
  })
  it('nakładanie dat i skrócenie poprzedniej pracy przy przenosinach', () => {
    const rows = [place('2026-01-01', null, { id: 'a' }), place('2025-01-01', '2025-06-30', { id: 'b' })]
    expect(clashes(rows, 'w1', { start_date: '2026-12-30', end_date: null }).map(p => p.id)).toEqual(['a'])
    expect(clashes(rows, 'w1', { start_date: '2025-07-01', end_date: '2025-12-31' })).toEqual([])
    expect(clashes(rows, 'inny', { start_date: '2026-12-30', end_date: null })).toEqual([])
    expect(placementToEnd(rows, 'w1', '2027-01-04')?.id).toBe('a')
    expect(placementToEnd(rows, 'w1', '2026-01-01')).toBeNull()
  })
  it('ostrzeżenia: umowa, limit, zmiana firmy i zajęte miejsca', () => {
    const a = order({ id: 'a', client_name: 'Firma A' })
    const b = order({ id: 'b', client_name: 'Firma B', headcount: 1 })
    const d = data({
      orders: [a, b],
      placements: [
        place('2026-06-01', null, { id: 'p', order_id: 'a' }),
        place('2026-06-01', null, { id: 'q', order_id: 'b', worker_id: 'w2' }),
      ],
    })
    const start = { start_date: '2027-01-04', end_date: null }
    const w = placementWarnings({ ...worker, contract_end: '2027-01-31' }, b, start, d, today).join('|')
    expect(w).toContain('umowa tylko do 31.01.2027')
    expect(w).toContain('zmienia się firma: sprawdź umowę')
    expect(w).toContain('miejsca są już zajęte')
    const long = { start_date: '2027-01-04', end_date: '2028-12-31' }
    expect(placementWarnings(worker, b, long, d, today).join('|')).toContain('03.07.2028 (limit 18 miesięcy)')
    // Miesiące u tego samego klienta w innej agencji firmy też się liczą
    const rest = {
      orders: [{ id: 'z', client_name: 'Firma B', client_nip: null, service: 'temp' as const }],
      placements: [place('2025-08-01', '2026-12-31', { id: 'r', order_id: 'z' })],
    }
    const other = placementWarnings(worker, b, long, { ...d, rest }, today).join('|')
    expect(other).toContain('limit 18 miesięcy')
    expect(other).not.toContain('03.07.2028')
    // Praca u nas nie ma limitu 18 miesięcy
    expect(placementWarnings(worker, order({ service: 'own' }), start, data({}), today)).toEqual([])
  })
  it('tablica: kto pracuje, kto zaraz kończy, kto jest gotowy i ile jest wolnych miejsc', () => {
    const people = ['w1', 'w2', 'w3', 'w4'].map(id => ({ ...worker, id }))
    people[3] = { ...people[3], contract_sign_status: null }
    const old = (id: string) => place('2026-01-01', '2026-02-01', { worker_id: id })
    const d = data({
      orders: [order({ headcount: 5 }), order({ id: 'r', service: 'recruitment' })],
      workers: people,
      placements: [place('2026-06-01'), place('2026-06-01', '2027-01-08', { worker_id: 'w2' }), old('w3'), old('w4')],
    })
    const b = board(d, today)
    expect(monday('2027-01-03')).toBe('2026-12-28')
    expect(b.weeks.slice(0, 2)).toEqual(['2026-12-28', '2027-01-04'])
    expect(b.rows.map(r => [r.state, r.soon])).toEqual([
      ['working', false],
      ['working', true],
      ['ready', false],
      ['not_ready', false],
    ])
    expect(b.rows[1].weeks.map(Boolean).slice(0, 3)).toEqual([true, true, false])
    expect(b.openings.map(x => [x.order.id, x.free])).toEqual([['o1', 3]])
  })

  const project = (p: Partial<AgencyProject> = {}): AgencyProject => ({
    id: 'p1',
    name: 'Stocznia',
    kind: 'workplace',
    status: 'active',
    parent_id: 'main',
    buyer_name: 'Stocznia SA',
    buyer_nip: '5260250274',
    site_address: null,
    start_date: null,
    end_date: null,
    terms: null,
    ...p,
  })
  const terms = {
    payment_days: 14,
    notice: null,
    hours: null,
    lodging: 'agency' as const,
    transport: 'client' as const,
    clothing: 'client' as const,
    requirements: null,
    notes: null,
  }
  const contract = {
    id: 'u1',
    project_id: 'p1',
    category: 'client',
    title: 'Umowa',
    counterparty_name: null,
    contract_number: null,
    valid_to: null as string | null,
    has_file: true,
    readonly: false,
  }
  const main = project({ id: 'main', name: 'Agencja', parent_id: null, buyer_name: null, buyer_nip: null })
  const settings = { ...NO_SETTINGS, project_id: 'main' }

  it('projekty agencji: bez noclegów i obcych projektów firmy, zakończone na końcu', () => {
    const projects = [
      main,
      project({ id: 'a', name: 'Alfa', status: 'finished' }),
      project({ id: 'n', kind: 'lodging' }),
      project({ id: 'x', parent_id: 'inny' }),
      project(),
    ]
    expect(agencyProjects({ projects, settings }).map(p => p.id)).toEqual(['p1', 'a'])
    expect(agencyProjects({ projects, settings: NO_SETTINGS })).toEqual([])
  })
  it('stan projektu: brak umowy i warunków, umowa po terminie, inna firma w zamówieniu', () => {
    const o = order({ project_id: 'p1', client_name: 'Stocznia SA', terms_on: '2026-01-01', worker_rate: 40 })
    const state = (d: Partial<AgencyData>, p = project()) =>
      projectState(data({ settings, orders: [o], projects: [main, p], ...d }), p, today).missing.join('|')
    expect(state({})).toMatch(/^umowa z firmą\|termin płatności\|kto zapewnia/)
    expect(state({ documents: [{ ...contract, valid_to: '2026-12-01' }] })).toContain('skończyła się 01.12.2026')
    const ready = project({ terms })
    expect(state({ documents: [contract] }, ready)).not.toMatch(/umowa z firmą|termin płatności|kto zapewnia/)
    expect(state({ orders: [{ ...o, client_name: 'Ktoś inny' }] })).toContain('firma inna niż w projekcie (Ktoś inny)')
    // Umowa innego projektu się nie liczy
    expect(state({ documents: [{ ...contract, project_id: 'p2' }] })).toContain('umowa z firmą')
    expect(state({}, project({ status: 'finished' }))).toBe('')
  })
  it('przejście do innego projektu przypomina o innych warunkach', () => {
    const a = project({ id: 'a', name: 'Budowa', terms })
    const b = project({ id: 'b', name: 'Kopalnia', terms: { ...terms, lodging: 'worker' } })
    const from = order({ id: 'oa', project_id: 'a' })
    const to = order({ id: 'ob', project_id: 'b' })
    const d = data({
      settings,
      projects: [main, a, b],
      orders: [from, to],
      placements: [place('2026-06-01', null, { order_id: 'oa' })],
    })
    const w = placementWarnings(worker, to, { start_date: '2027-01-04', end_date: null }, d, today).join('|')
    expect(w).toMatch(/nocleg/i)
    expect(orderLabel(to, d)).toBe('Kopalnia: Magazyn Sp. z o.o., Magazynier')
    const groups = byProject(board(d, today).rows, d, today)
    expect(groups.map(g => [g.name, g.rows.length])).toEqual([['Budowa', 1]])
    const past = { ...d, placements: [place('2026-06-01', '2026-07-01', { order_id: 'oa' })] }
    expect(byProject(board(past, today).rows, past, today).map(g => g.name)).toEqual(['Bez pracy'])
  })

  it('godziny: dni skierowania, wklejanie, rozliczenie i suma do Kadr', () => {
    const period = '2026-12'
    const rows = [place('2026-12-10', '2026-12-20')]
    const ok = allowedDays(rows, 'o1', 'w1', period)
    expect([ok[8], ok[9], ok[19], ok[20]]).toEqual([false, true, true, false])
    // 10, 11, 14–18 grudnia to 7 dni roboczych
    expect(fullTime(period, ok).reduce((a, b) => a + b)).toBe(56)
    expect(spread(60, period, ok).reduce((a, b) => a + b)).toBe(60)
    const w = { ...worker, first_name: 'Jan', last_name: 'Kowalski' }
    const all = Array(31).fill(true)
    const excel = ['Kowalski Jan', ...Array.from({ length: 31 }, (_, i) => (i < 2 ? '7,5' : '')), '15'].join('\t')
    const a = parsePasted(`Osoba\t1\t2\n${excel}`, [w], period, () => all)
    expect(a.rows[0].hours.slice(0, 3)).toEqual([7.5, 7.5, 0])
    expect(a.unmatched).toEqual([])
    const b = parsePasted('Kowalski Jan 168 godz.\nObcy Piotr 10', [w], period, () => all)
    expect(b.rows[0].hours.reduce((x, y) => x + y)).toBe(168)
    expect(b.unmatched).toEqual(['Obcy Piotr 10'])
    const o = order({ worker_rate: 34, client_rate: 48, extra_cost: 1.5 })
    const list = [{ worker_id: 'w1', hours: [8, 2] }]
    expect(settle(o, { rows: list, rates: null })).toEqual({
      hours: 10,
      pay: 340,
      cost: 424.6,
      revenue: 480,
      left: 55.4,
    })
    // Zatwierdzone godziny liczą się po starych stawkach
    expect(settle(o, { rows: list, rates: { ...orderRates(o), client_rate: 50 } }).revenue).toBe(500)
    const sheet = (hours: number[], worker_rate: number) => ({
      period,
      rows: [{ worker_id: 'w1', hours }],
      rates: { ...orderRates(o), worker_rate },
    })
    const [sum] = payrollRows([sheet([8, 0], 30), sheet([0, 8], 40)])
    expect([sum.hours.slice(0, 2), sum.rate]).toEqual([[8, 8], 35])
  })

  it('cofnięcie zatwierdzenia zabiera z Kadr to, co lista tam przekazała', () => {
    const period = '2026-12'
    const list = (id: string, hours: number[]) => ({
      period,
      rows: [{ worker_id: id, hours: normalizeRows(period, [{ worker_id: id, hours }])[0].hours }],
      rates: { worker_rate: 30, client_rate: 40, employer_pct: null, extra_cost: null },
    })
    const [a, b, a2] = [list('w1', [8, 8]), list('w2', [8]), list('w1', [0, 0, 4])]
    const sent = mergeIntoMonth([], payrollRows([a, b, a2]))
    // w1 był na dwóch listach: zostają godziny z drugiej; w2 bez zmian
    const back = takeBack(sent, payrollRows([a, b, a2]), payrollRows([b, a2]))
    expect(back.left).toEqual([])
    expect(back.rows.map(r => [r.worker_id, r.hours])).toEqual([
      ['w1', 4],
      ['w2', 8],
    ])
    // Osoba tylko z tej listy znika z miesiąca, więc skreślona przy poprawce nie dostanie wypłaty
    expect(takeBack(sent, payrollRows([a, b, a2]), payrollRows([a, a2])).rows.map(r => r.worker_id)).toEqual(['w1'])
    // Urlop wpisany w Kadrach zostaje, ręcznie zmienione godziny też
    const withLeave = sent.map(r => (r.worker_id === 'w2' ? { ...r, absences: '5-6 UW' } : r))
    expect(
      takeBack(withLeave, payrollRows([a, b, a2]), payrollRows([a, a2])).rows.find(r => r.worker_id === 'w2'),
    ).toMatchObject({ hours: 0, absences: '5-6 UW' })
    const manual = sent.map(r => (r.worker_id === 'w2' ? { ...r, hours: 6, days: [{ day: 1, hours: 6 }] } : r))
    const kept = takeBack(manual, payrollRows([a, b, a2]), payrollRows([a, a2]))
    expect([kept.left, kept.rows.find(r => r.worker_id === 'w2')?.hours]).toEqual([['w2'], 6])
  })
})

it('klucz do strony z polską literą tej samej długości jest odrzucany bez błędu', () => {
  const site = { site_key: 'abcd' } as Parameters<typeof keyMatches>[0]
  expect(keyMatches(site, 'abcż')).toBe(false)
  expect(keyMatches(site, 'abcd')).toBe(true)
  expect(keyMatches(site, null)).toBe(false)
})

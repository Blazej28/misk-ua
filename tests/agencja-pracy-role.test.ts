import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  accessLabel,
  accessToSave,
  agencyKeys,
  agencyOfTokens,
  agencyRole,
  agencyTokens,
  canView,
  effectivePermissions,
  isAgencyOnly,
  moduleLevels,
} from '@/lib/team'
import { legal, limits, NO_SETTINGS, type AgencyData, type Order } from '@/lib/work-agency/core'
import { oddities, unchecked } from '@/lib/work-agency/hours'
import { agencyView } from '@/lib/work-agency/roles'
import { AGENCY_TABS, agencyHref } from '@/lib/work-agency/tabs'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const MAIN = '33333333-3333-4333-8333-333333333333'

describe('role brygadzisty i rekrutera', () => {
  const foreman = agencyTokens('foreman', [A])
  it('nie dają żadnego innego dostępu, a zapis je zachowuje', () => {
    for (const saved of [foreman, agencyTokens('recruiter', [])]) {
      expect(accessToSave('invoicer', saved)).toEqual(saved)
      expect(isAgencyOnly('invoicer', saved)).toBe(true)
      expect(moduleLevels('invoicer', saved)).toEqual({})
      expect(effectivePermissions('invoicer', saved)).toEqual([])
      for (const s of ['invoices', 'documents', 'hr', 'team'] as const) expect(canView('invoicer', [], s)).toBe(false)
    }
    expect(agencyRole('invoicer', foreman)).toEqual({ role: 'foreman', projects: [A] })
    expect(accessLabel('invoicer', foreman)).toBe('Brygadzista (Agencja pracy)')
  })
  it('wpis obok innego dostępu albo przy innej roli nic nie znaczy i znika przy zapisie', () => {
    expect(agencyRole('invoicer', [...foreman, 'invoices'])).toBeNull()
    expect(agencyRole('invoicer', [...foreman, 'agency:recruiter'])).toBeNull()
    expect(agencyRole('company_admin', foreman)).toBeNull()
    expect(agencyRole('invoicer', ['agency:foreman:'])).toBeNull()
    expect(accessToSave('invoicer', [...foreman, 'module:work_agency:full'])).toEqual(['module:work_agency:full'])
  })
})

describe('co dostaje węższa rola', () => {
  const order = (id: string, project_id: string): Order => ({
    id,
    company_id: 'f',
    client_name: 'Stocznia',
    client_nip: '5260250274',
    contact_name: 'Jan Kontakt',
    phone: '500',
    email: 'a@b.pl',
    service: 'temp',
    job: 'Spawacz',
    city: 'Gdynia',
    headcount: 2,
    start_date: null,
    end_date: null,
    worker_rate: 40.11,
    client_rate: 60.22,
    terms_on: null,
    project_id,
    employer_pct: 20.33,
    extra_cost: 1.44,
    status: 'active',
    notes: 'tajna notatka',
  })
  const project = (id: string, parent_id: string | null) => ({
    id,
    name: id === MAIN ? 'Agencja' : `Projekt ${id[0]}`,
    parent_id,
    kind: 'workplace',
    status: 'active',
    buyer_name: 'Stocznia',
    buyer_nip: '5260250274',
    site_address: null,
    start_date: null,
    end_date: null,
    terms: { payment_days: 30 } as never,
  })
  const worker = (id: string) => ({ id, first_name: 'Jan', last_name: id, phone: '511', active: true }) as never
  const place = (id: string, order_id: string, worker_id: string) => ({
    id,
    company_id: 'f',
    order_id,
    worker_id,
    start_date: '2026-12-01',
    end_date: null,
  })
  const d: AgencyData = {
    settings: { ...NO_SETTINGS, kraz_number: '12345', project_id: MAIN },
    candidates: [{ id: 'k', name: 'Kandydat' } as never],
    orders: [order('o1', A), order('o2', B)],
    placements: [place('p1', 'o1', 'w1'), place('p2', 'o2', 'w2')],
    workers: [worker('w1'), worker('w2')],
    projects: [project(MAIN, null), project(A, MAIN), project(B, MAIN)],
    documents: [{ id: 'dok', title: 'Umowa' } as never],
    agency: 'first',
    agencies: [{ key: 'first', name: 'Agencja' }],
    rest: { orders: [], placements: [] },
    brand: { name: 'Agencja', company: 'Firma', logo: null },
    only: true,
    role: null,
    submitted: 3,
  }
  it('brygadzista: tylko swój projekt, bez stawek, kandydatów, dokumentów i telefonów', () => {
    const v = agencyView(d, { role: 'foreman', projects: [A] })
    expect(v.orders.map(o => o.id)).toEqual(['o1'])
    expect(v.workers.map(w => w.id)).toEqual(['w1'])
    expect(v.projects.map(p => p.id)).toEqual([MAIN, A])
    const text = JSON.stringify(v)
    for (const s of ['40.11', '60.22', '20.33', '1.44', '5260250274', '511', 'Kandydat', 'Umowa', 'tajna', '12345'])
      expect(text).not.toContain(s)
  })
  it('rekruter: kandydaci i wolne miejsca ze stawką pracownika, bez stawki firmy i kartoteki', () => {
    const v = agencyView(d, { role: 'recruiter', projects: [] })
    expect([v.candidates.length, v.orders.length, v.workers.length]).toEqual([1, 2, 0])
    expect(v.orders[0].worker_rate).toBe(40.11)
    const text = JSON.stringify(v)
    for (const s of ['60.22', '20.33', '1.44', '5260250274', 'Umowa', 'tajna', 'Kontakt']) expect(text).not.toContain(s)
  })
})

it('sprawdzanie godzin: kogo odhaczyć i na co spojrzeć', () => {
  const hours = (list: Record<number, number>) => Array.from({ length: 31 }, (_, i) => list[i + 1] ?? 0)
  const rows = [
    { worker_id: 'a', hours: hours({ 1: 8 }) },
    { worker_id: 'b', hours: hours({ 1: 14, 6: 4 }) },
    { worker_id: 'c', hours: hours({}) },
  ]
  expect(unchecked(rows, ['a'])).toEqual(['b'])
  const all = Array<boolean>(31).fill(true)
  expect(oddities(rows[0], '2026-12', all)).toEqual([])
  // 6.12.2026 to niedziela
  expect(oddities(rows[1], '2026-12', all)).toEqual(['ponad 12 godzin: dzień 1', 'niedziela albo święto: dzień 6'])
  expect(oddities({ hours: hours({ 1: 10 }) }, '2026-12', hours({ 1: 1 }).map(Boolean))).toEqual([
    'o 2 godz. więcej niż pełny etat',
  ])
})

it('tylko wybrane trasy agencji wpuszczają brygadzistę i rekrutera', () => {
  const uses = (f: string, role: string) => readFileSync(`app/api/agencja-pracy/${f}/route.ts`, 'utf8').includes(role)
  for (const f of ['godziny', 'godziny/[id]', 'godziny/odczyt']) expect(uses(f, "['foreman']")).toBe(true)
  for (const f of ['kandydaci', 'kandydaci/[id]']) expect(uses(f, "['recruiter']")).toBe(true)
  for (const f of ['zamowienia', 'projekty', 'przydzialy', 'dokumenty', 'ustawienia', 'strona', 'godziny/kadry'])
    expect(uses(f, 'foreman') || uses(f, 'recruiter')).toBe(false)
})

it('dział w menu ma te same części co zakładki', () => {
  const nav = readFileSync('components/nav/use-nav-model.tsx', 'utf8')
  for (const [tab, title] of AGENCY_TABS) {
    expect(nav).toContain(`title: '${title}'`)
    expect(nav).toContain(`href: '${agencyHref(tab)}'`)
  }
})

describe('kilka agencji w jednej firmie', () => {
  const of = (id: string) => `agency:of:${id}`
  it('bez wskazania agencji osoba widzi tylko pierwszą', () => {
    expect(agencyKeys(['module:work_agency:full'])).toEqual(['first'])
    expect(agencyKeys(null)).toEqual(['first'])
    expect(agencyKeys(['agency:of:', 'agency:of:*', of(A)])).toEqual([A])
    expect(agencyOfTokens(['first'])).toEqual([])
    expect(agencyOfTokens(['first', A])).toEqual([of('first'), of(A)])
  })
  it('zapis dostępu zachowuje agencje rekrutera i osoby od całej agencji, a innym ich nie dopisuje', () => {
    expect(agencyRole('invoicer', ['agency:recruiter', of(A)])).toEqual({ role: 'recruiter', projects: [] })
    expect(accessToSave('invoicer', ['agency:recruiter', of(A)])).toEqual(['agency:recruiter', of(A)])
    const all = ['module:work_agency:full', of(A)]
    expect(accessToSave('invoicer', all)).toEqual(all)
    expect(isAgencyOnly('invoicer', all)).toBe(true)
    expect(accessToSave('invoicer', ['invoices', of(A)])).toEqual(['invoices'])
    // Samo wskazanie agencji bez roli nic nie daje
    expect(agencyRole('invoicer', [of(A)])).toBeNull()
    expect(isAgencyOnly('invoicer', [of(A)])).toBe(false)
  })
  it('każda trasa wpisu z adresu sprawdza jego agencję', () => {
    for (const f of ['kandydaci', 'zamowienia', 'ogloszenia', 'przydzialy', 'godziny'])
      expect(readFileSync(`app/api/agencja-pracy/${f}/[id]/route.ts`, 'utf8'), f).toContain('guardAgencyRow(')
  })
  it('limit 18 miesięcy liczy się dla firmy, a nie dla nazwy agencji', () => {
    const o = (id: string) => ({ id, client_name: 'Stocznia', client_nip: '5260250274', service: 'temp' as const })
    const p = (order_id: string, start_date: string, end_date: string) =>
      ({ id: order_id, company_id: 'f', order_id, worker_id: 'w', start_date, end_date }) as never
    const all = legal({
      orders: [o('a')] as never,
      placements: [p('a', '2026-01-01', '2026-12-31')],
      rest: { orders: [o('b')], placements: [p('b', '2025-01-01', '2025-12-31')] },
    })
    expect(limits(all.placements, all.orders, '2026-12-30')[0].exceeded).toBe(true)
  })
})

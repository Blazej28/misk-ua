import { describe, expect, it } from 'vitest'
import {
  formatHistory,
  historyRequest,
  laborCost,
  matchProject,
  parseWorkMessage,
  periodRange,
  photoKindFromCaption,
  workDescription,
} from '@/lib/site-workers/core'
import { moduleFlags, moduleForPath } from '@/lib/modules'

const today = '2026-11-30'
const projects = [
  { id: 'A', name: 'Osiedle Zielone, bud. B' },
  { id: 'B', name: 'Hala Modlińska' },
  { id: 'C', name: 'Biurowiec Prosta 20' },
  { id: 'D', name: 'Zielone Wzgórza' },
]

describe('parseWorkMessage', () => {
  it('reads hours and description', () => {
    const p = parseWorkMessage('Zielone B 8h wylewka 2 piętro', today)
    expect(p.hours).toBe(8)
    expect(p.date).toBe(today)
    expect(p.rest).toContain('wylewka')
  })
  it('decimal hours and words', () => {
    expect(parseWorkMessage('Modlińska 7,5 godz. murowanie', today).hours).toBe(7.5)
    expect(parseWorkMessage('Modlińska 9 godzin', today).hours).toBe(9)
  })
  it('time range', () => {
    expect(parseWorkMessage('wczoraj Prosta 7-15 tynki', today)).toMatchObject({ hours: 8, date: '2026-11-29' })
    expect(parseWorkMessage('Prosta od 7:30 do 16 tynki', today).hours).toBe(8.5)
  })
  it('explicit date, not in the future', () => {
    expect(parseWorkMessage('28.11 Prosta 8h', today).date).toBe('2026-11-28')
    // 05.12 = rok temu, dawniej niż 62 dni → zostaje dziś
    expect(parseWorkMessage('05.12 Prosta 8h', today).date).toBe(today)
  })
  it('no hours', () => {
    expect(parseWorkMessage('Zielone wylewka', today).hours).toBeNull()
    expect(parseWorkMessage('Zielone 30h', today).hours).toBeNull()
  })
})

describe('matchProject', () => {
  it('matches declined name', () => {
    expect(matchProject('na Modlinskiej 8h', projects).project?.id).toBe('B')
  })
  it('number alone does not match', () => {
    expect(matchProject('20 h tynki', projects).project).toBeNull()
  })
  it('better match wins', () => {
    expect(matchProject('Prosta 20 8h', projects).project?.id).toBe('C')
  })
  it('tie resolved by assignment, else ambiguous', () => {
    const r = matchProject('Zielone 8h', projects)
    expect(r.project).toBeNull()
    expect(r.ambiguous.map(p => p.id).sort()).toEqual(['A', 'D'])
    expect(matchProject('Zielone 8h', projects, ['D']).project?.id).toBe('D')
  })
  it('description drops project words', () => {
    const p = parseWorkMessage('Hala Modlińska 8h montaż regałów', today)
    const m = matchProject(p.rest, projects)
    expect(workDescription(p.rest, m.used)).toBe('montaz regalow')
  })
})

describe('other helpers', () => {
  it('history request', () => {
    expect(historyRequest('historia')).toBe('week')
    expect(historyRequest('Historia miesiąc')).toBe('month')
    expect(historyRequest('moje godziny dziś')).toBe('day')
    expect(historyRequest('Zielone 8h')).toBeNull()
  })
  it('photo kind', () => {
    expect(photoKindFromCaption('Zielone paragon kleje')).toBe('receipt')
    expect(photoKindFromCaption('przeciek klatka B')).toBe('problem')
    expect(photoKindFromCaption('Zielone tynki gotowe')).toBe('progress')
    expect(photoKindFromCaption('Zielone')).toBeNull()
  })
  it('week starts on Monday', () => {
    expect(periodRange('week', '2026-11-30').from).toBe('2026-11-30')
    expect(periodRange('week', '2026-12-03').from).toBe('2026-11-30')
    expect(periodRange('month', '2026-11-30').from).toBe('2026-11-01')
  })
  it('history text', () => {
    const t = formatHistory('tydzień', [
      { project_name: 'Hala', hours: 8, kind: 'hours' },
      { project_name: 'Hala', hours: 7.5, kind: 'hours' },
      { project_name: null, hours: 4, kind: 'hours' },
      { project_name: 'Hala', hours: null, kind: 'receipt' },
    ])
    expect(t).toContain('Hala – 15,5 h')
    expect(t).toContain('4 h bez budowy')
  })
  it('labor cost', () => {
    expect(laborCost(8, 35)).toBe(280)
    expect(laborCost(8, null)).toBeNull()
  })
  it('module is part of Projects', () => {
    expect(moduleForPath('/invoices/projects/pracownicy')).toBe('site_workers')
    expect(moduleForPath('/invoices/projects/123')).toBe('projects')
    expect(moduleFlags(['projects'])).toMatchObject({ projects: false, site_workers: false })
  })
})

import { canView, effectivePermissions } from '@/lib/team'
describe('dostęp do Pracowników na budowach', () => {
  it('księgowa nigdy nie widzi (nawet z zaznaczonym uprawnieniem), właściciel i administrator tak', () => {
    expect(canView('accountant', effectivePermissions('accountant'), 'site_workers')).toBe(false)
    expect(canView('accountant', [...effectivePermissions('accountant'), 'site_workers'], 'site_workers')).toBe(false)
    expect(canView('invoicer', ['invoices', 'site_workers'], 'site_workers')).toBe(true)
    expect(canView('company_owner', effectivePermissions('company_owner'), 'site_workers')).toBe(true)
    expect(canView('company_admin', ['invoices'], 'site_workers')).toBe(true)
    expect(canView('viewer', [], 'site_workers')).toBe(false)
  })
})

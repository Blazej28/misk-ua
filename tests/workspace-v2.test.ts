import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FileText } from 'lucide-react'
import {
  activeInSections,
  buildFirmWorkspace,
  buildOfficeWorkspace,
  mobileTabs,
  splitByGroup,
  type WsItem,
  type WsSection,
} from '@/components/nav/workspace-v2'
import { buildPanelV2, CLIENTS_TABS } from '@/components/nav/panel-v2'
import { isPlOnlyPath } from '@/lib/country/ua/pl-only'
import { accountingScope } from '@/lib/tax-forms'

/**
 * Nowy układ (workspace_v2) nie może zgubić żadnej pozycji menu klasycznego. Pozycje są czytane z kodu
 * use-nav-model.tsx, więc nowa pozycja bez miejsca w nowym menu = czerwony test: dopisz jej adres
 * do FIRM_SECTIONS / FIRM_MORE / OFFICE_SECTIONS w components/nav/workspace-v2.ts.
 */
const src = readFileSync('components/nav/use-nav-model.tsx', 'utf8')
const cut = (a: string, b?: string) => src.slice(src.indexOf(a), b ? src.indexOf(b) : undefined)
const itemsIn = (code: string): WsItem[] =>
  [...new Set([...code.matchAll(/href:\s*'([^']+)'/g)].map(m => m[1]))]
    .filter(h => !isPlOnlyPath(h))
    .map(href => ({
      title: href,
      href,
      icon: FileText,
    }))
// Ewidencja NGO jest w menu tylko przy tej formie firmy (scope.uepik), tu forma nieznana
const classicOffice = itemsIn(cut('const accountantTopItems', 'const clientTopItems')).filter(
  i => i.href !== '/ksiegi/uepik',
)
const classicFirm = [
  ...itemsIn(cut('const clientTopItems', 'const managementNavItems')),
  { title: 'Zakupy', href: '/invoices?tab=purchases', icon: FileText },
]
const management = itemsIn(cut('const managementNavItems', 'const activeClientGroupId'))
const v2 = buildPanelV2(accountingScope(null))

const firm = (hrPinned = false) => buildFirmWorkspace(classicFirm, management, { hrPinned })
const office = () =>
  buildOfficeWorkspace({
    office: [...v2.office, ...CLIENTS_TABS],
    client: [...v2.main, ...v2.more],
    classic: classicOffice,
    management,
  })
const firmAll = (w: ReturnType<typeof firm>) => [...w.main, ...(w.more ? [w.more] : [])]
const officeAll = (w: ReturnType<typeof office>) => [...w.main, ...w.client, ...(w.settings ? [w.settings] : [])]
const hrefs = (s: WsSection[]) => s.flatMap(x => x.items.map(i => i.href))
const path = (h: string) => h.split('?')[0]

describe('Nowe menu firmy', () => {
  it('czyta pozycje menu klasycznego', () => {
    expect(classicFirm.length).toBeGreaterThan(45)
    expect(classicOffice.length).toBeGreaterThan(45)
    expect(management.length).toBeGreaterThan(5)
  })

  it('ma działy w ustalonej kolejności', () => {
    expect(firm().main.map(s => s.title)).toEqual(['Dziś', 'Dokumenty', 'Sprzedaż', 'Koszty', 'Pieniądze', 'Operacje'])
    expect(firm(true).main.at(-1)!.title).toBe('Kadry')
  })

  it.each([false, true])('każda pozycja klasyczna jest dokładnie raz (kadry przypięte: %s)', pinned => {
    const all = hrefs(firmAll(firm(pinned)))
    expect(new Set(all).size).toBe(all.length)
    expect([...classicFirm, ...management].map(i => i.href).filter(h => !all.includes(h))).toEqual([])
  })

  it('każda pozycja ma świadomie wybrane miejsce, a nie „Pozostałe”', () => {
    expect(
      firm()
        .more!.items.filter(i => i.group === 'Pozostałe')
        .map(i => i.href),
    ).toEqual([])
  })

  it('nowa, nieznana pozycja trafia do „Pozostałe”, nie znika', () => {
    const w = buildFirmWorkspace([...classicFirm, { title: 'X', href: '/nowe', icon: FileText }], [], {
      hrPinned: false,
    })
    expect(w.more!.items.find(i => i.href === '/nowe')?.group).toBe('Pozostałe')
  })

  it('nie dodaje niczego, czego osoba nie ma w menu klasycznym', () => {
    const w = buildFirmWorkspace([{ title: 'Dokumenty', href: '/client/documents', icon: FileText }], [], {
      hrPinned: true,
    })
    expect(hrefs(w.main)).toEqual(['/client/documents'])
    expect(w.more).toBeNull()
  })

  it('podświetla właściwy dział', () => {
    const at = (p: string, q = '') => activeInSections(firmAll(firm()), p, q).sectionId
    expect(at('/client')).toBe('ws-today')
    expect(at('/client/documents')).toBe('ws-docs')
    expect(at('/invoices')).toBe('ws-sales')
    expect(at('/invoices', 'tab=purchases')).toBe('ws-costs')
    expect(at('/invoices/bank/accounts')).toBe('ws-money')
    expect(at('/invoices/projects/abc')).toBe('ws-ops')
    expect(at('/hr/contracts')).toBe('ws-more')
  })
})

describe('Nowe menu biura', () => {
  it('ma działy w ustalonej kolejności', () => {
    expect(office().main.map(s => s.title)).toEqual([
      'Dziś',
      'Klienci',
      'Dokumenty i wyjątki',
      'Terminy',
      'Komunikacja',
      'Biuro',
    ])
  })

  it('każda pozycja klasyczna i Panelu 2.0 jest osiągalna, adresy się nie powtarzają', () => {
    const w = office()
    const all = hrefs(officeAll(w))
    expect(new Set(all).size).toBe(all.length)
    const have = new Set([
      ...all.map(path),
      ...officeAll(w).flatMap(s => s.items.flatMap(i => (i.also ?? []).map(path))),
    ])
    const want = [
      ...v2.office,
      ...CLIENTS_TABS,
      ...[...v2.main, ...v2.more].flatMap(s => s.items),
      ...classicOffice,
      ...management,
    ]
    expect(want.map(i => path(i.href)).filter(h => !have.has(h))).toEqual([])
    expect(w.client.find(s => s.id === 'ws-rest')?.items.map(i => i.href) ?? []).toEqual([])
  })

  it('podświetla właściwy dział', () => {
    const at = (p: string, q = '') => activeInSections(officeAll(office()), p, q).sectionId
    expect(at('/')).toBe('ws-today')
    expect(at('/companies')).toBe('ws-clients')
    expect(at('/biuro/faktury')).toBe('ws-office')
    expect(at('/invoices', 'tab=sales')).toBe('sprzedaz')
  })
})

describe('Telefon', () => {
  it('firma: Dziś, Dokumenty, Pieniądze; bez dostępu do bankowości wchodzi kolejny dział', () => {
    const w = firm()
    expect(mobileTabs('firm', w.main).map(s => s.title)).toEqual(['Dziś', 'Dokumenty', 'Pieniądze'])
    const less = w.main.filter(s => s.id !== 'ws-money')
    expect(mobileTabs('firm', less).map(s => s.title)).toEqual(['Dziś', 'Dokumenty', 'Sprzedaż'])
  })
  it('biuro: Dziś i Klienci na początku', () => {
    expect(mobileTabs('office', office().main).map(s => s.id)).toEqual([
      'ws-today',
      'ws-clients',
      'ws-exceptions',
      'ws-comm',
    ])
  })
  it('„Więcej” dzieli długą listę na grupy', () => {
    expect(splitByGroup(firm().more).map(g => g.title)).toEqual([
      'Kadry i płace',
      'Raporty',
      'Księgowość (podgląd)',
      'Komunikacja',
      'Firma',
      'Ustawienia',
    ])
  })
})

// Mapa starych tras w dokumentacji jest liczona z kodu menu. Po zmianie menu: npx vitest run tests/workspace-v2.test.ts -u
it('mapa tras w dokumentacji zgadza się z menu', async () => {
  const names = new Map([...src.matchAll(/title:\s*'([^']+)'[^{}]*?href:\s*'([^']+)'/g)].map(m => [m[2], m[1]]))
  const where = (sections: WsSection[], href: string) => {
    const s =
      sections.find(x => x.items.some(i => i.href === href)) ??
      sections.find(x => x.items.some(i => path(i.href) === href || i.also?.includes(href)))!
    const i = s.items.find(x => x.href === href)
    return `${s.title}${i?.group ? ` → ${i.group}` : ''}`
  }
  const table = (items: WsItem[], sections: WsSection[]) =>
    ['| Adres | Nazwa w menu klasycznym | Miejsce w nowym układzie |', '|---|---|---|']
      .concat(items.map(i => `| \`${i.href}\` | ${names.get(i.href) ?? ''} | ${where(sections, i.href)} |`))
      .join('\n')
  const dedupe = (a: WsItem[]) => a.filter((i, n) => a.findIndex(x => x.href === i.href) === n)
  const o = office()
  o.client.forEach(s => (s.title = `Wybrany klient: ${s.title}`))
  await expect(`# Mapa: menu klasyczne i nowy układ

Adresy ekranów się nie zmieniły. Zmieniło się tylko miejsce w menu. Tabelę generuje
\`npx vitest run tests/workspace-v2.test.ts -u\` z kodu menu, a ten sam test pilnuje, że żadna pozycja nie ginie.

## Firma

${table([...classicFirm, ...management], firmAll(firm()))}

## Biuro

${table(dedupe([...classicOffice, ...v2.office.map(i => ({ ...i, group: undefined })), ...[...v2.main, ...v2.more].flatMap(s => s.items), ...management]), officeAll(o))}
`).toMatchFileSnapshot('../docs/implementation/omega-product-v2/mapa-tras.md')
})

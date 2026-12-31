import { describe, expect, it } from 'vitest'
import { hrefScore } from '@/components/nav/panel-v2'
import { CLIENT_SIDEBAR_ORDER_V2, PURCHASES_HREF, regroupClientMenu } from '@/components/nav/client-menu-version'

const it_ = (href: string) => ({ href })
const legacy = [
  {
    id: 'invoices',
    title: 'Faktury i sprzedaż',
    icon: 'i',
    items: [
      it_('/invoices'),
      it_('/invoices/recurring'),
      it_('/invoices/projects'),
      it_('/invoices/offers'),
      it_('/invoices/wz'),
      it_('/invoices/zostan-protokolantem'),
      it_('/invoices/price-list'),
    ],
  },
  {
    id: 'documents',
    title: 'Dokumenty i księgowość',
    icon: 'd',
    items: [
      it_('/client/documents'),
      it_('/invoices/wz-od-dostawcow'),
      it_('/invoices/zakupy-z-platform'),
      it_('/invoices/do-zaplacenia'),
      it_('/invoices/bank/accounts'),
      it_('/client/taxes'),
      it_('/ksiegi'),
      it_('/ksiegi/srodki-trwale'),
      it_('/invoices/vat'),
      it_('/nowa-pozycja'),
    ],
  },
  { id: 'hr', title: 'Kadry i płace', icon: 'h', items: [it_('/hr')] },
]
const out = regroupClientMenu(legacy, {
  purchases: it_(PURCHASES_HREF),
  icons: { purchases: 'p', money: 'm', books: 'b' },
})
const group = (id: string) => out.find(g => g.id === id)!

describe('Menu przedsiębiorcy (etap 1)', () => {
  it('żadna pozycja nie znika, dochodzi tylko „Zakupy”', () => {
    const before = legacy.flatMap(g => g.items.map(i => i.href)).sort()
    const after = out.flatMap(g => g.items.map(i => i.href)).sort()
    expect(after).toEqual([...before, PURCHASES_HREF].sort())
  })

  it('grupy: Sprzedaż, Zakupy i koszty, Pieniądze, Księgowość (podgląd)', () => {
    expect(out.map(g => g.title)).toEqual([
      'Sprzedaż',
      'Zakupy i koszty',
      'Pieniądze',
      'Księgowość (podgląd)',
      'Kadry i płace',
    ])
    expect(group('money').items.map(i => i.href)).toEqual([
      '/invoices/do-zaplacenia',
      '/invoices/bank/accounts',
      '/client/taxes',
    ])
    expect(group('books').items.map(i => i.href)).toEqual(['/ksiegi', '/ksiegi/srodki-trwale', '/invoices/vat'])
  })

  it('Sprzedaż: najczęstsze na górze, „Zostań protokolantem” na końcu', () => {
    expect(group('invoices').items.map(i => i.href)).toEqual([
      '/invoices',
      '/invoices/recurring',
      '/invoices/offers',
      '/invoices/price-list',
      '/invoices/projects',
      '/invoices/wz',
      '/invoices/zostan-protokolantem',
    ])
  })

  it('Zakupy i koszty: „Zakupy” pierwsze, nieznane pozycje z dawnej grupy trafiają tutaj', () => {
    const hrefs = group('purchases').items.map(i => i.href)
    expect(hrefs[0]).toBe(PURCHASES_HREF)
    expect(hrefs).toContain('/nowa-pozycja')
  })

  it('pozycje to te same obiekty (uprawnienia i obszary bez zmian)', () => {
    expect(group('money').items[0]).toBe(legacy[1].items[3])
  })

  it('bez dawnych grup zwraca menu bez zmian', () => {
    const only = [legacy[2]]
    expect(
      regroupClientMenu(only, { purchases: it_(PURCHASES_HREF), icons: { purchases: 'p', money: 'm', books: 'b' } }),
    ).toBe(only)
  })

  it('kolejność menu ma każdą nową grupę', () => {
    for (const id of ['invoices', 'purchases', 'money', 'books'])
      expect(CLIENT_SIDEBAR_ORDER_V2).toContain(`group:${id}`)
  })

  it('podświetlenie: na zakładce Zakupy wygrywa „Zakupy”, na Sprzedaży „Faktury”', () => {
    expect(hrefScore(PURCHASES_HREF, '/invoices', 'tab=purchases')).toBeGreaterThan(
      hrefScore('/invoices', '/invoices', 'tab=purchases'),
    )
    expect(hrefScore(PURCHASES_HREF, '/invoices', 'tab=sales')).toBe(-1)
    expect(hrefScore(PURCHASES_HREF, '/invoices', '')).toBe(-1)
    expect(hrefScore('/invoices', '/invoices', '')).toBeGreaterThan(-1)
  })
})

describe('Panel biura: „Klienci” z zakładkami', () => {
  it('jedna pozycja „Klienci” zamiast siedmiu, podświetlana na każdej zakładce', async () => {
    const { buildPanelV2, CLIENTS_TABS, activeHrefIn } = await import('@/components/nav/panel-v2')
    const v2 = buildPanelV2({ known: false } as never, null)
    const hrefs = v2.office.map(i => i.href)
    for (const t of CLIENTS_TABS.filter(t => t.href !== '/companies')) expect(hrefs).not.toContain(t.href)
    const klienci = v2.office.find(i => i.href === '/companies')!
    expect(klienci.title).toBe('Klienci')
    for (const t of CLIENTS_TABS) expect(activeHrefIn(v2.office, t.href, '')).toBe('/companies')
    // Inne ekrany pod /companies/… mają własne pozycje i nadal wygrywają
    expect(activeHrefIn(v2.office, '/companies/czas-pracy', '')).toBe('/companies/czas-pracy')
  })
})

describe('Panel biura: ekran „Dziś”', () => {
  it('jedna pozycja „Dziś” zamiast „Mój dzień” i „Panel księgowej”, stary adres podświetla „Dziś”', async () => {
    const { buildPanelV2, activeHrefIn } = await import('@/components/nav/panel-v2')
    const v2 = buildPanelV2({ known: false } as never, null)
    const hrefs = v2.office.map(i => i.href)
    expect(hrefs).not.toContain('/moj-dzien')
    const dzis = v2.office.find(i => i.href === '/')!
    expect(dzis.title).toBe('Dziś')
    expect(dzis.group).toBe('Na dziś')
    expect(v2.office[0].href).toBe('/')
    expect(activeHrefIn(v2.office, '/moj-dzien', '')).toBe('/')
  })
})

describe('Ustawienia w jednym miejscu (etap 4)', () => {
  it('każda pozycja dawnego „Zarządzania” ma kartę w jednej z sekcji Ustawień', async () => {
    const { MANAGEMENT_CARDS, SETTINGS_SECTIONS } = await import('@/components/nav/settings-version')
    const ids = SETTINGS_SECTIONS.map(s => s.id)
    for (const c of Object.values(MANAGEMENT_CARDS)) expect(ids).toContain(c.section)
    // /companies, /client/my-accountants, /integrations i /settings mają już własne karty na ekranie Ustawień
    expect(Object.keys(MANAGEMENT_CARDS).sort()).toEqual(
      ['/activity', '/archive', '/settings/phones', '/settings/whatsapp'].sort(),
    )
  })
})

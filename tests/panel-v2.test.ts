import { describe, expect, it } from 'vitest'
import { activeHrefIn, buildPanelV2, hrefScore } from '@/components/nav/panel-v2'
import { accountingScope } from '@/lib/tax-forms'

// Adresy z menu księgowej 1.0 (components/nav/use-nav-model.tsx) – w 2.0 nic nie może zniknąć
const V1_ACCOUNTANT = [
  '/', '/companies', '/companies/statusy', '/companies/zus', '/companies/czas-pracy', '/kalendarz', '/biuro/faktury', '/rozliczenie', '/ksef', '/messages',
  '/client/documents', '/all-documents', '/approvals', '/checklists',
  '/invoices', '/invoices/projects', '/invoices/projects/pracownicy', '/invoices/bank', '/invoices/vat', '/invoices/vat/informacje',
  '/tax-obligations', '/tax-obligations/klienci',
  '/ksiegi', '/ksiegi/srodki-trwale', '/pit-roczne', '/ksiegowosc', '/ksiegowosc/rozrachunki', '/ksiegowosc/sprawozdania',
  '/whatsapp', '/ai-center', '/si-msk',
  '/hr', '/hr/employees', '/hr/contracts', '/hr/attendance', '/hr/absences', '/hr/payroll', '/hr/deklaracje', '/hr/documents', '/hr/legalizacja',
]
const paths = (v2: ReturnType<typeof buildPanelV2>) =>
  [...v2.office, ...v2.main.flatMap(s => s.items), ...v2.more.flatMap(s => s.items)].map(i => i.href.split('?')[0])

describe('Panel księgowej 2.0', () => {
  it('ma 5 głównych zakładek w kolejności księgowej', () => {
    const v2 = buildPanelV2(accountingScope(null))
    expect(v2.main.map(s => s.id)).toEqual(['sprzedaz', 'koszty', 'zus', 'podatki', 'srodki'])
  })

  it.each([
    ['nieznana forma', null],
    ['ryczałt', { legal_form: 'jdg', tax_form: 'ryczalt' }],
    ['KPiR', { legal_form: 'jdg', tax_form: 'liniowy' }],
    ['spółka', { legal_form: 'spolka_zoo', tax_form: 'cit_19' }],
  ])('zawiera każdą pozycję menu 1.0 (%s)', (_n, company) => {
    const have = new Set(paths(buildPanelV2(accountingScope(company))))
    expect(V1_ACCOUNTANT.filter(h => !have.has(h))).toEqual([])
  })

  it('ewidencja przychodów w Sprzedaży przy ryczałcie, KPiR w Podatkach', () => {
    const rycz = buildPanelV2(accountingScope({ legal_form: 'jdg', tax_form: 'ryczalt' }))
    expect(rycz.main.find(s => s.id === 'sprzedaz')!.items.some(i => i.href === '/ksiegi')).toBe(true)
    const kpir = buildPanelV2(accountingScope({ legal_form: 'jdg', tax_form: 'liniowy' }))
    expect(kpir.main.find(s => s.id === 'podatki')!.items.some(i => i.href === '/ksiegi')).toBe(true)
    expect(kpir.main.find(s => s.id === 'sprzedaz')!.items.some(i => i.href === '/ksiegi')).toBe(false)
  })

  it('każdy adres występuje raz (jedna podświetlona pozycja)', () => {
    const v2 = buildPanelV2(accountingScope(null))
    const all = [...v2.office, ...v2.main.flatMap(s => s.items), ...v2.more.flatMap(s => s.items)].map(i => i.href)
    expect(new Set(all).size).toBe(all.length)
  })

  it('rozpoznaje zakładkę faktur po parametrze', () => {
    const items = [{ href: '/invoices?tab=sales' }, { href: '/invoices?tab=purchases' }, { href: '/invoices/new' }]
    expect(activeHrefIn(items, '/invoices', '')).toBe('/invoices?tab=sales')
    expect(activeHrefIn(items, '/invoices', 'tab=purchases&m=2026-10')).toBe('/invoices?tab=purchases')
    expect(activeHrefIn(items, '/invoices/new', '')).toBe('/invoices/new')
    expect(activeHrefIn(items, '/invoices/abc', '')).toBe('/invoices?tab=sales')
  })

  it('ZUS i Podatki na tej samej stronie rozliczenia', () => {
    const items = [{ href: '/rozliczenie?sekcja=zus' }, { href: '/rozliczenie' }]
    expect(activeHrefIn(items, '/rozliczenie', 'sekcja=zus')).toBe('/rozliczenie?sekcja=zus')
    expect(activeHrefIn(items, '/rozliczenie', 'month=2026-11')).toBe('/rozliczenie')
    expect(hrefScore('/', '/companies', '')).toBe(-1)
  })
})

describe('Panel 2.0 – firma na KPiR', () => {
  it('KPiR w Podatkach, rozliczenie jako PIT (KPiR)', async () => {
    const { buildPanelV2 } = await import('@/components/nav/panel-v2')
    const v2 = buildPanelV2({ known: true, kpir: true, ryczalt: false, pelna: false, cit: false, pit: true, vat: true })
    const pod = v2.main.find(s => s.id === 'podatki')!
    expect(pod.items[0].title).toBe('PIT (KPiR) i VAT za miesiąc')
    expect(pod.items.some(i => i.href === '/ksiegi' && i.title === 'KPiR i zaliczki PIT')).toBe(true)
    expect(v2.main.find(s => s.id === 'sprzedaz')!.items.some(i => i.href === '/ksiegi')).toBe(false)
  })
})

describe('Panel 2.0 – spółka CIT i firma bez VAT', () => {
  it('spółka CIT: bez ZUS właściciela, rozliczenie jako CIT', () => {
    const v2 = buildPanelV2(accountingScope({ legal_form: 'spolka_zoo', tax_form: 'cit_9' }))
    expect(v2.main.find(s => s.id === 'zus')!.items.some(i => i.href === '/rozliczenie?sekcja=zus')).toBe(false)
    expect(v2.main.find(s => s.id === 'podatki')!.items[0].title).toBe('CIT i VAT za miesiąc')
  })
  it('JDG bez VAT: rozliczenie bez VAT, ZUS właściciela jest', () => {
    const v2 = buildPanelV2(accountingScope({ legal_form: 'jdg', tax_form: 'skala', vat_payer: false }))
    expect(v2.main.find(s => s.id === 'podatki')!.items[0].title).toBe('PIT (KPiR) za miesiąc')
    expect(v2.main.find(s => s.id === 'zus')!.items.some(i => i.href === '/rozliczenie?sekcja=zus')).toBe(true)
  })
})

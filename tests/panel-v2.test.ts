import { describe, expect, it } from 'vitest'
import { activeHrefIn, buildPanelV2, hrefScore } from '@/components/nav/panel-v2'
import { accountingScope } from '@/lib/tax-forms'

// Adresy z menu księgowej 1.0 (components/nav/use-nav-model.tsx) – w 2.0 nic nie może zniknąć
const V1_ACCOUNTANT = [
  '/',
  '/moj-dzien',
  '/companies',
  '/companies/statusy',
  '/companies/czas-pracy',
  '/kalendarz',
  '/biuro/faktury',
  '/rozliczenie',
  '/messages',
  '/client/documents',
  '/all-documents',
  '/approvals',
  '/checklists',
  '/invoices',
  '/invoices/projects',
  '/invoices/projects/pracownicy',
  '/invoices/bank',
  '/invoices/vat',
  '/tax-obligations',
  '/tax-obligations/klienci',
  '/ksiegi/srodki-trwale',
  '/ksiegowosc/rozrachunki',
  '/ksiegowosc/potwierdzenia-sald',
  '/whatsapp',
  '/ai-center',
  '/si-msk',
  '/hr',
  '/hr/employees',
  '/hr/contracts',
  '/hr/attendance',
  '/hr/absences',
  '/hr/documents',
]
// Pozycja menu albo zakładka ekranu z menu (`also`, np. „Klienci” → Statusy, ZUS, JPK…) – adres jest osiągalny
const paths = (v2: ReturnType<typeof buildPanelV2>) =>
  [...v2.office, ...v2.main.flatMap(s => s.items), ...v2.more.flatMap(s => s.items)].flatMap(i =>
    [i.href, ...(i.also ?? [])].map(h => h.split('?')[0]),
  )

describe('Panel księgowej 2.0', () => {
  it('ma 7 głównych zakładek w kolejności księgowej', () => {
    const v2 = buildPanelV2(accountingScope(null))
    expect(v2.main.map(s => s.id)).toEqual(['sprzedaz', 'koszty', 'bank', 'zus', 'podatki', 'wyslij', 'srodki'])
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
  it('rozliczenie jako PIT (KPiR), bez KPiR PL w menu', async () => {
    const { buildPanelV2 } = await import('@/components/nav/panel-v2')
    const v2 = buildPanelV2({ known: true, kpir: true, ryczalt: false, pelna: false, cit: false, pit: true, vat: true })
    const pod = v2.main.find(s => s.id === 'podatki')!
    expect(pod.items[0].title).toBe('ПДФО і ПДВ за місяць')
    expect(v2.main.find(s => s.id === 'sprzedaz')!.items.some(i => i.href === '/ksiegi')).toBe(false)
  })
})

describe('Panel 2.0 – spoločnosť a firma bez DPH', () => {
  it('s.r.o.: bez odvodov SZČO, rozliczenie jako CIT', () => {
    const v2 = buildPanelV2(accountingScope({ legal_form: 'spolka_zoo', tax_form: 'cit_19' }))
    expect(v2.main.find(s => s.id === 'zus')!.items.some(i => i.href === '/rozliczenie?sekcja=zus')).toBe(false)
    expect(v2.main.find(s => s.id === 'podatki')!.items[0].title).toBe('ПДВ і прибуток за місяць')
  })
  it('SZČO bez DPH: rozliczenie bez VAT, odvody SZČO sú', () => {
    const v2 = buildPanelV2(accountingScope({ legal_form: 'jdg', tax_form: 'skala', vat_payer: false }))
    expect(v2.main.find(s => s.id === 'podatki')!.items[0].title).toBe('ПДФО за місяць')
    expect(v2.main.find(s => s.id === 'zus')!.items.some(i => i.href === '/rozliczenie?sekcja=zus')).toBe(true)
  })
})

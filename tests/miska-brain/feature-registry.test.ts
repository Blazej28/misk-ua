import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isPlOnlyPath } from '@/lib/country/ua/pl-only'
import { APP_GUIDE } from '@/lib/si-msk/app-guide'

/**
 * Rejestr funkcji MiSKi (MISK Brain 360, pkt 9): MiSKa wie o aplikacji tylko to, co jest w app-guide.ts.
 * Ten test porównuje opis z kodem w obie strony:
 *  1. każda pozycja menu (components/nav/use-nav-model.tsx) jest w opisie – adresem albo nazwą,
 *  2. każdy ekran panelu (app/(dashboard)/…/page.tsx) jest w opisie adresem albo na liście wyjątków z powodem,
 *  3. każdy adres ekranu podany w opisie istnieje w kodzie (MiSKa nie odsyła do nieistniejących stron).
 * Nowy ekran bez opisu = czerwony test: dopisz go do app-guide.ts (zasada z CLAUDE.md) albo tutaj do wyjątków.
 */

const GUIDE = APP_GUIDE

/** Ekrany opisane nazwą (nie adresem), przekierowania i podstrony – z powodem. */
const DESCRIBED_ELSEWHERE: Record<string, string> = {
  '/admin/intent-patterns': 'wewnętrzne (wzorce intencji WhatsApp)',
  '/ai-center/approval-queue': 'Centrum AI – kolejka akceptacji, opisana w linii Centrum AI',
  '/client/checklist': 'Panel klienta → „Checklista dokumentów”',
  '/client/help': 'przekierowanie',
  '/client/invoices': 'przekierowanie',
  '/client/my-companies': 'przełącznik firm / Moje firmy',
  '/client/settlements': 'przekierowanie',
  '/dla-ciebie': 'tylko konto demo: „napiszemy dla Ciebie”',
  '/finance': 'przekierowanie',
  '/help': 'Pomoc',
  '/hr/attendance/print': 'wydruk listy obecności',
  '/hr/timesheets': 'menu „Czas pracy”',
  '/invoices/bank/potwierdzenie': 'potwierdzenie przelewu, opisane w linii Bank',
  '/invoices/contractors': 'Kontrahenci',
  '/invoices/import': 'przekierowanie importu',
  '/invoices/offers/protokoly/nowy': 'Protokoły odbioru → nowy',
  '/invoices/price-list/kalkulator': 'Cennik → kalkulator',
  '/invoices/price-list/materialy': 'Cennik → „Zużycie materiałów”',
  '/invoices/products': 'przekierowanie',
  '/invoices/sales': 'przekierowanie',
  '/invoices/settings': 'przekierowanie',
  '/invoices/warehouse/products': 'przekierowanie',
  '/invoices/warehouse/remanent': 'Magazyn → remanent',
  '/invoices/wz/new': 'przekierowanie',
  '/misk/koszt-miski': 'firma MiSK – przekierowanie do panelu obsługi',
  '/misk/obsluga': 'firma MiSK – przekierowanie do panelu obsługi',
  '/misk/prowizja-biur': 'firma MiSK – przekierowanie do panelu obsługi',
  '/misk/rozliczenia': 'firma MiSK – przekierowanie do panelu obsługi',
  '/misk/zuzycie-firm': 'firma MiSK – przekierowanie do panelu obsługi',
  '/monthly-settlement': 'przekierowanie',
  '/nimda/ai-quality': 'panel superadmina',
  '/nimda/integration-requests': 'panel superadmina',
  '/przechowalnia/kalendarz': 'moduł Przechowalnia (opisany nazwą)',
  '/przechowalnia/klienci': 'moduł Przechowalnia (opisany nazwą)',
  '/przechowalnia/komplety': 'moduł Przechowalnia (opisany nazwą)',
  '/przechowalnia/komplety/nowy': 'moduł Przechowalnia (opisany nazwą)',
  '/przechowalnia/magazyn': 'moduł Przechowalnia (opisany nazwą)',
  '/przechowalnia/rozliczenia': 'moduł Przechowalnia (opisany nazwą)',
  '/przechowalnia/ustawienia': 'moduł Przechowalnia (opisany nazwą)',
  '/settings/email': 'Ustawienia → „Adres e-mail firmy”',
  '/settings/invoices': 'Ustawienia → „Ustawienia faktur”',
  '/settings/password': 'Ustawienia → zmiana hasła',
  '/settings/zuzycie': 'Ustawienia → „Zużycie”',
  '/users': 'przekierowanie do Dostępów firmy',
  '/wizyty/propozycje': 'Wizyty → propozycje',
}

/** Słowa w opisie wyglądające jak adres, a niebędące ekranem („do/bezterminowo”, „/np”, języki, plik w lib/). */
const NOT_SCREENS = new Set(['/bezterminowo', '/edycji', '/np', '/pl', '/ru', '/sk', '/ua', '/lib/office/limits-flag'])

/* UA: ekrany tylko-PL (lib/country/ua/pl-only.ts) nie otwierają się, więc MiSKa ich nie opisuje. */
function pages(dir: string): string[] {
  return (readdirSync(dir, { recursive: true }) as string[])
    .map(f => f.replace(/\\/g, '/'))
    .filter(f => f.endsWith('page.tsx'))
    .map(f => `/${f}`.replace(/\/page\.tsx$/, '').replace(/\/\([^)]*\)/g, '') || '/')
}

describe('Rejestr funkcji: opis MiSKi zgodny z kodem', () => {
  it('każda pozycja menu jest w opisie aplikacji (adresem albo nazwą)', () => {
    const nav = readFileSync('components/nav/use-nav-model.tsx', 'utf8')
    const items = [...nav.matchAll(/title:\s*'([^']+)'[^}]*?href:\s*'([^']+)'/g)]
      .map(m => ({
        title: m[1],
        href: m[2],
      }))
      .filter(i => !isPlOnlyPath(i.href.split('?')[0]))
    expect(items.length).toBeGreaterThan(50)
    const missing = items.filter(i => !GUIDE.includes(i.href.split('?')[0]) && !GUIDE.includes(i.title))
    expect(missing, 'Dopisz te pozycje menu do lib/si-msk/app-guide.ts').toEqual([])
  })

  it('każdy ekran panelu jest w opisie albo na liście wyjątków', () => {
    const routes = pages('app/(dashboard)').filter(r => r !== '/' && !r.includes('[') && !isPlOnlyPath(r))
    const missing = routes.filter(r => !GUIDE.includes(r) && !(r in DESCRIBED_ELSEWHERE))
    expect(
      missing,
      'Nowy ekran: opisz go w lib/si-msk/app-guide.ts albo dodaj do DESCRIBED_ELSEWHERE z powodem',
    ).toEqual([])
    // wyjątek dla ekranu, który zniknął albo już jest opisany adresem – do usunięcia z listy
    const stale = Object.keys(DESCRIBED_ELSEWHERE).filter(r => !routes.includes(r) || GUIDE.includes(r))
    expect(stale, 'Usuń z DESCRIBED_ELSEWHERE').toEqual([])
  })

  it('każdy adres w opisie istnieje w kodzie', () => {
    const all = pages('app')
    const patterns = all.map(
      r => new RegExp(`^${r.replace(/[.*+?^${}()|\\]/g, '\\$&').replace(/\\\[[^\]]+\\\]|\[[^\]]+\]/g, '[^/]+')}$`),
    )
    const paths = new Set([...GUIDE.matchAll(/(?<![\p{L}\p{N}_.:/])(\/[a-z][a-z0-9\-/]*[a-z0-9])/gu)].map(m => m[1]))
    // „/join-klient/…” w opisie = ekran z parametrem: wystarczy, że jakiś ekran zaczyna się od tego adresu
    const bad = [...paths].filter(
      p => !NOT_SCREENS.has(p) && !patterns.some(re => re.test(p)) && !all.some(r => r.startsWith(`${p}/`)),
    )
    expect(bad, 'Opis wskazuje ekrany, których nie ma – popraw app-guide.ts').toEqual([])
  })
})

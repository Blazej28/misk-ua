import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { availableTours, moduleTours, stepsForLayout, tourSteps, TOURS, type TourContext } from '@/lib/tour/tours'
import { FIRM_MORE, FIRM_SECTIONS, OFFICE_SECTIONS } from '@/components/nav/workspace-v2'
import { MODULE_KEYS, type ModuleKey } from '@/lib/modules'
import { APP_GUIDE } from '@/lib/si-msk/app-guide'

/**
 * Samouczek krok po kroku (lib/tour/tours.ts): każde miejsce, które samouczek podświetla, musi istnieć w kodzie.
 * Zmiana nazwy znacznika data-tour, adresu menu albo grupy menu bez poprawki samouczka = czerwony test.
 */

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

const SOURCE = [...walk('app'), ...walk('components')].map(f => readFileSync(f, 'utf8')).join('\n')
const NAV = ['components/nav/use-nav-model.tsx', 'components/nav/panel-v2.ts', 'components/nav/client-menu-version.ts']
  .map(f => readFileSync(f, 'utf8'))
  .join('\n')

// Kroki obu układów programu (klasyczny i nowy): każdy z nich musi trafiać w istniejące miejsca
const steps = [false, true].flatMap(v2 => TOURS.flatMap(t => stepsForLayout(t, v2).map(s => ({ tour: t.id, ...s }))))

describe('samouczki – miejsca na ekranie istnieją w kodzie', () => {
  it('każdy znacznik data-tour z kroków jest w komponentach', () => {
    const missing: string[] = []
    for (const s of steps) {
      for (const m of (s.target ?? '').matchAll(/\[data-tour="([^"]+)"\]/g)) {
        if (!SOURCE.includes(`data-tour="${m[1]}"`)) missing.push(`${s.tour}: ${m[1]}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('każda grupa menu (navGroup, data-nav-group) istnieje', () => {
    const missing: string[] = []
    for (const s of steps) {
      const groups = [s.navGroup, ...[...(s.target ?? '').matchAll(/\[data-nav-group="([^"]+)"\]/g)].map(m => m[1])]
      for (const g of groups.filter(Boolean)) {
        if (!NAV.includes(`id: '${g}'`) && !SOURCE.includes(`data-nav-group="${g}"`)) missing.push(`${s.tour}: ${g}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('każda pozycja menu (nav) jest w menu bocznym', () => {
    const missing = steps.filter(s => s.nav && !NAV.includes(`'${s.nav}'`)).map(s => `${s.tour}: ${s.nav}`)
    expect(missing).toEqual([])
  })

  it('każdy ekran (route, nav) istnieje w app/(dashboard)', () => {
    const page = (href: string) => {
      const path = href.split(/[?#]/)[0]
      return existsSync(join('app/(dashboard)', path, 'page.tsx'))
    }
    const missing = steps
      .flatMap(s => [s.route, s.nav].filter((x): x is string => !!x).map(h => ({ tour: s.tour, h })))
      .filter(x => !page(x.h))
      .map(x => `${x.tour}: ${x.h}`)
    expect(missing).toEqual([])
  })

  it('identyfikatory samouczków są unikalne, każdy ma kroki', () => {
    const ids = TOURS.map(t => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const t of TOURS) expect(t.steps.length).toBeGreaterThan(0)
  })

  it('MiSKa zna samouczki (app-guide.ts)', () => {
    expect(APP_GUIDE).toContain('Samouczki krok po kroku')
    for (const t of TOURS.filter(t => t.group !== 'moduly')) expect(APP_GUIDE).toContain(`„${t.title}”`)
  })
})

/** Moduły bez własnego samouczka i dlaczego. Nowy moduł: dopisz samouczek w lib/tour/tours.ts, nie wyjątek. */
const NO_TOUR: Partial<Record<ModuleKey, string>> = {
  retention: 'pole przy fakturze i projekcie, bez własnego ekranu',
  si_msk: 'krok „MiSKa – Twoja asystentka” w „Pierwszych krokach”',
  referral: 'jedna pozycja menu z opisem na ekranie, nie dotyczy prowadzenia firmy',
  app_footer: 'tylko dopisek na fakturze',
}

describe('samouczki – nowe funkcje', () => {
  it('każdy moduł programu ma samouczek (albo powód, dlaczego nie)', () => {
    const covered = new Set(TOURS.map(t => t.module))
    const missing = MODULE_KEYS.filter(k => !covered.has(k) && !NO_TOUR[k])
    expect(missing).toEqual([])
    expect(MODULE_KEYS.filter(k => covered.has(k) && NO_TOUR[k])).toEqual([])
  })
})

describe('samouczki – nowy układ', () => {
  const v2 = TOURS.flatMap(t => stepsForLayout(t, true).map(s => ({ tour: t.id, mode: t.mode, ...s })))

  /** Dział nowego menu, w którym jest pozycja, i jego podtytuł w „Więcej”. */
  const place = (href: string, mode: string): string[] => {
    if (mode === 'accountant') return [OFFICE_SECTIONS.find(s => s.hrefs.includes(href))?.title ?? '?']
    const main = FIRM_SECTIONS.find(s => s.hrefs.includes(href))
    if (main) return [main.title]
    if (href.startsWith('/hr')) return ['Więcej', 'Kadry i płace']
    return ['Więcej', FIRM_MORE.find(([, hrefs]) => hrefs.includes(href))?.[0] ?? '?']
  }

  it('krok o pozycji menu mówi, w którym dziale nowego menu ona jest', () => {
    const wrong = v2
      .filter(s => s.nav)
      .filter(s => place(s.nav!, s.mode).some(name => !s.body.includes(name)))
      .map(s => `${s.tour}: ${s.nav} jest w ${place(s.nav!, s.mode).join(' → ')}`)
    expect(wrong).toEqual([])
  })

  it('teksty nie odsyłają do nazw, których w nowym układzie nie ma', () => {
    const old =
      /Panel(u|em)? klienta|Panel biura|Zakupy i koszty|Grup[aęy] |Firma → „(Magazyn|Pojazdy|Moje polisy|Narzędzia)/
    // Bez „Więcej”: Ustawienia i Firma nie są działami głównego menu
    const bare = /(^|[^→„”] )(Ustawienia|Firma) →/
    const wrong = v2
      .filter(s => s.mode !== 'private')
      .filter(s => old.test(`${s.title} ${s.body}`) || bare.test(s.body))
      .map(s => `${s.tour}: ${s.title}`)
    expect(wrong).toEqual([])
  })

  it('klasyczny układ nie dostaje kroków ani nazw z nowego', () => {
    const classic = TOURS.flatMap(t => stepsForLayout(t, false))
    expect(classic.filter(s => /Skanuj”|„Operacje”|„Więcej”|Do decyzji/.test(s.body)).map(s => s.title)).toEqual([])
    expect(classic.some(s => s.target?.includes('today-'))).toBe(false)
  })
})

describe('samouczki – dopasowanie do firmy', () => {
  const client = (modules: TourContext['modules'], view?: TourContext['view']): TourContext => ({
    mode: 'client',
    modules,
    view,
  })

  it('moduł wyłączony w firmie = bez jego samouczka', () => {
    const ids = availableTours(client({ warehouse: false, projects: true })).map(t => t.id)
    expect(ids).not.toContain('modul-magazyn')
    expect(ids).toContain('modul-projekty')
  })

  it('moduły włączane na życzenie: samouczek dopiero, gdy wiadomo, że są włączone', () => {
    expect(availableTours(client(null)).map(t => t.id)).not.toContain('modul-wizyty')
    expect(availableTours(client({ bookings: true })).map(t => t.id)).toContain('modul-wizyty')
  })

  it('bez uprawnień do faktur nie ma samouczka faktury', () => {
    const ids = availableTours(client(null, { invoices: false })).map(t => t.id)
    expect(ids).not.toContain('pierwsza-faktura')
    expect(ids).toContain('pierwsze-kroki')
  })

  it('tryb księgowej ma tylko samouczki biura', () => {
    const list = availableTours({ mode: 'accountant' })
    expect(list.length).toBeGreaterThan(0)
    expect(list.every(t => t.mode === 'accountant')).toBe(true)
  })

  it('krok o MiSCe znika, gdy moduł MiSKa jest wyłączony', () => {
    const t = TOURS.find(x => x.id === 'pierwsze-kroki')!
    expect(tourSteps(t, client({ si_msk: true })).some(s => s.target?.includes('miska-chat'))).toBe(true)
    expect(tourSteps(t, client({ si_msk: false })).some(s => s.target?.includes('miska-chat'))).toBe(false)
  })

  it('krok „Moduły dopasowane do Twojej firmy” pokazuje tylko włączone moduły', () => {
    const ids = moduleTours(client({ hr: true, warehouse: false, tire_storage: true })).map(t => t.id)
    expect(ids).toContain('modul-kadry')
    expect(ids).toContain('modul-przechowalnia')
    expect(ids).not.toContain('modul-magazyn')
  })
})

import { IS_UA } from '@/lib/country'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MODULE_KEYS, MODULES, moduleForPath } from '@/lib/modules'
import {
  changeMap,
  CORE_AREAS,
  describeModuleChange,
  findCoreArea,
  findModules,
  MODULE_INFO,
  moduleIndustries,
  planModuleChange,
  recommendedOff,
} from '@/lib/modules/catalog'
import { moduleFlags } from '@/lib/modules'
import { describeWrite, hrefForWrite, needsConfirmation } from '@/lib/si-msk/pending-writes-core'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

// Fałszywa baza dla setCompanyModules i narzędzia MiSKi
const db = {
  companies: [] as { id: string; disabled_modules: string[] }[],
  company_onboarding: [] as { company_id: string; analysis: unknown; chosen_modules?: unknown }[],
  company_users: [] as { company_id: string; user_id: string; role: string; hidden_modules: string[] }[],
  /** ile razy zapis ma „przegrać” z równoległą zmianą */
  collide: 0,
}
// Opłaty za dodatkowe moduły mają własny test (tests/dodatkowe-moduly.test.ts)
vi.mock('@/lib/modules/addons-server', () => ({
  blockedAddons: async () => ({ consent: [], locked: [] }),
  higherPackageText: () => '',
  syncAddons: async () => {},
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: 'companies' | 'company_onboarding' | 'company_users') => {
      const filters: [string, unknown][] = []
      let patch: Record<string, unknown> | null = null
      const rows = () =>
        (db[table] as Record<string, unknown>[]).filter(r =>
          filters.every(([k, v]) =>
            k === 'disabled_modules' ? `{${(r[k] as string[]).map(x => `"${x}"`).join(',')}}` === v : r[k] === v,
          ),
        )
      const q = {
        select: () => q,
        update: (p: Record<string, unknown>) => ((patch = p), q),
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (res: (v: unknown) => void) => {
          if (patch) {
            if (table === 'companies' && db.collide > 0) {
              db.collide--
              // ktoś inny w międzyczasie wyłączył Polisy
              db.companies[0].disabled_modules = [...db.companies[0].disabled_modules, 'insurance']
              return res({ data: [], error: null })
            }
            const list = rows()
            for (const r of list) Object.assign(r, patch)
            return res({ data: list, error: null })
          }
          return res({ data: rows(), error: null })
        },
      }
      return q
    },
  }),
}))

import { setCompanyModules } from '@/lib/modules/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { moduleManagerTool } from '@/lib/si-msk/module-manager'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'

beforeEach(() => {
  db.companies = [{ id: 'A', disabled_modules: ['warehouse', 'hr', 'legalization'] }]
  db.company_onboarding = [{ company_id: 'A', analysis: { industry: 'handel' } }]
  db.company_users = [
    { company_id: 'A', user_id: 'u1', role: 'accountant', hidden_modules: [] },
    { company_id: 'A', user_id: 'u2', role: 'hr', hidden_modules: ['reports'] },
  ]
  db.collide = 0
})

describe('katalog modułów – jedno źródło prawdy', () => {
  it('każdy moduł ma wpis z ekranem wewnątrz aplikacji i słowami', () => {
    for (const k of MODULE_KEYS) {
      expect(MODULE_INFO[k].href.startsWith('/')).toBe(true)
      expect(MODULE_INFO[k].words.length).toBeGreaterThan(0)
    }
  })
  it('ekran modułu istnieje w aplikacji, a moduły z blokadą strony wskazują swój ekran', () => {
    const pages = new Set<string>()
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) walk(p)
        else if (e.name === 'page.tsx')
          pages.add(
            '/' +
              path
                .relative('app', path.dirname(p))
                .split(path.sep)
                .filter(s => !/^\(.*\)$/.test(s))
                .join('/'),
          )
      }
    }
    walk('app')
    for (const k of MODULE_KEYS) {
      const href = MODULE_INFO[k].href
      expect(pages.has(href), `${k}: ${href}`).toBe(true)
      const owner = moduleForPath(href)
      if (owner) expect(owner, href).toBe(k)
    }
    for (const a of CORE_AREAS) expect(pages.has(a.href), a.href).toBe(true)
    expect(existsSync('app/(dashboard)/settings/program/page.tsx')).toBe(true)
  })
  it('rozpoznaje polecenia z MISK ADAPTIVE BUSINESS 360', () => {
    expect(findModules('Włącz magazyn')[0]).toBe('warehouse')
    expect(findModules('Chcę zarządzać pracownikami')[0]).toBe('hr')
    expect(findModules('Potrzebuję projektów')[0]).toBe('projects')
    expect(findModules('Chcę faktury cykliczne')[0]).toBe('recurring')
    expect(findModules('Potrzebuję floty')[0]).toBe('vehicles')
    expect(findModules('Ukryj magazyn')[0]).toBe('warehouse')
    expect(findModules('WZ od dostawców')[0]).toBe('wz_received')
    expect(findModules('pracownicy na budowie')[0]).toBe('site_workers')
    expect(findModules('kasa fiskalna')[0]).toBe('cash_register')
    expect(findModules('')).toEqual([])
    expect(findModules('pogoda w Krakowie')).toEqual([])
  })
  it('rdzeń (ПДВ, ЄСВ) rozpoznany jako niewyłączalny', () => {
    expect(findCoreArea('вимкни ПДВ')?.label).toBe('Реєстр ПДВ')
    expect(findCoreArea('wyłącz ZUS')?.label).toBe('Податки та ЄСВ')
  })
  it('branże z onboardingu (bez drugiej listy)', () => {
    expect(moduleIndustries('tire_storage')).toContain('motoryzacja')
    expect(recommendedOff('handel', moduleFlags(['warehouse']))).toEqual(['warehouse'])
  })
})

describe('skutki zmiany modułu', () => {
  it('włączenie podrzędnego włącza też nadrzędny', () => {
    const c = planModuleChange(['hr', 'legalization'], 'legalization', true)
    expect(c.together).toEqual([{ key: 'hr', on: true }])
    expect(changeMap(c)).toEqual({ legalization: true, hr: true })
    expect(describeModuleChange(c)).toContain('Kadry i płace')
  })
  it.skipIf(IS_UA)('wyłączenie nadrzędnego chowa podrzędne, dane zostają', () => {
    const c = planModuleChange([], 'hr', false)
    expect(c.hiddenChildren).toEqual(['legalization', 'work_agency'])
    expect(describeModuleChange(c)).toContain('dane zostają')
  })
  it('bez zmian, gdy już w tym stanie', () => {
    expect(planModuleChange(['warehouse'], 'warehouse', false).noop).toBe(true)
  })
})

describe('setCompanyModules – wspólny zapis', () => {
  it('zmienia tylko podane klucze i zachowuje ustawienie podrzędnych', async () => {
    const r = await setCompanyModules('A', { hr: true }, { isSuperAdmin: false })
    expect(r.ok).toBe(true)
    // legalizacja zostaje wyłączona (jej własne ustawienie), magazyn bez zmian
    expect(db.companies[0].disabled_modules.sort()).toEqual(['warehouse'])
  })
  it('równoległa zmiana nie ginie (zapis warunkowy, ponowienie)', async () => {
    db.collide = 1
    const r = await setCompanyModules('A', { warehouse: true }, { isSuperAdmin: false })
    expect(r.ok).toBe(true)
    expect(db.companies[0].disabled_modules).toContain('insurance')
    expect(db.companies[0].disabled_modules).not.toContain('warehouse')
  })
  it('stała kolizja = czytelny błąd, nie cichy sukces', async () => {
    db.collide = 10
    const r = await setCompanyModules('A', { warehouse: true }, { isSuperAdmin: false })
    expect(r.ok).toBe(false)
  })
})

describe('MiSKa Module Manager', () => {
  const run = (t: ReturnType<typeof moduleManagerTool>, args: Record<string, unknown>) =>
    t.execute!(args as never, { toolCallId: 't', messages: [] }) as unknown as Promise<Record<string, unknown>>
  const make = (canEdit: boolean, actions: MiskaAssistantAction[] = [], canHide = true) =>
    moduleManagerTool({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase: createServiceRoleClient() as any,
      companyId: 'A',
      userId: 'u1',
      canEdit,
      canHide,
      isSuperAdmin: false,
      actions,
    })

  it('włączenie i wyłączenie wymagają potwierdzenia, odczyty nie', () => {
    expect(needsConfirmation('moduly', { akcja: 'wlacz', modul: 'warehouse' })).toBe(true)
    expect(needsConfirmation('moduly', { akcja: 'wylacz', modul: 'warehouse' })).toBe(true)
    expect(needsConfirmation('moduly', { akcja: 'lista' })).toBe(false)
    expect(needsConfirmation('moduly', { akcja: 'szukaj', fraza: 'magazyn' })).toBe(false)
    expect(describeWrite('moduly', { akcja: 'wlacz', modul: 'warehouse' })).toContain('Увімкнути модуль «Magazyn»')
    expect(describeWrite('moduly', { akcja: 'wylacz', fraza: 'magazyn' })).toContain('збережені дані залишаться')
    expect(hrefForWrite('moduly')).toBe('/settings/program')
  })

  it('osoba bez prawa zmiany nie dostaje akcji wlacz / wylacz w schemacie', () => {
    const t = make(false)
    const schema = t.inputSchema as unknown as { safeParse: (v: unknown) => { success: boolean } }
    expect(schema.safeParse({ akcja: 'wlacz', modul: 'warehouse' }).success).toBe(false)
    expect(schema.safeParse({ akcja: 'szukaj', fraza: 'magazyn' }).success).toBe(true)
  })

  it('lista, szukaj i polec', async () => {
    const t = make(false)
    expect(String((await run(t, { akcja: 'lista' })).moduly)).toContain('Magazyn (wyłączony)')
    const found = await run(t, { akcja: 'szukaj', fraza: 'chcę zarządzać pracownikami' })
    expect(String((found.moduly as string[])[0])).toContain('Kadry i płace [wyłączony')
    expect(String((await run(t, { akcja: 'szukaj', fraza: 'wyłącz ZUS' })).rdzen)).toContain('nie da się')
    const rec = await run(t, { akcja: 'polec' })
    expect(rec.branza).toBe('Торгівля')
    expect(String((rec.polecane as string[]).join())).toContain('Magazyn')
  })

  it.skipIf(IS_UA)('po „Zapisz”: zapis z potwierdzeniem z bazy i odświeżenie menu', async () => {
    const actions: MiskaAssistantAction[] = []
    const t = make(true, actions)
    const r = await run(t, { akcja: 'wlacz', modul: 'legalization' })
    expect(r.ok).toBe(true)
    expect(String(r.zapisano)).toContain('Razem z nim włączono: „Kadry i płace”')
    expect(db.companies[0].disabled_modules).toEqual(['warehouse'])
    expect(actions).toEqual([{ type: 'modules-changed', companyId: 'A' }])
    const off = await run(t, { akcja: 'wylacz', fraza: 'kadry' })
    expect(String(off.zapisano)).toContain('Zapisane dane zostają')
    expect(db.companies[0].disabled_modules.sort()).toEqual(['hr', 'warehouse'])
  })

  it('ukryj / pokaż: tylko menu tej osoby, firma bez zmian', async () => {
    expect(needsConfirmation('moduly', { akcja: 'ukryj', modul: 'insurance' })).toBe(true)
    expect(describeWrite('moduly', { akcja: 'ukryj', fraza: 'polisy' })).toContain('лише у вашому меню')
    const actions: MiskaAssistantAction[] = []
    const t = make(false, actions)
    const r = await run(t, { akcja: 'ukryj', fraza: 'ukryj polisy' })
    expect(r.ok).toBe(true)
    expect(db.company_users[0].hidden_modules).toEqual(['insurance'])
    // cudze menu i moduły firmy bez zmian
    expect(db.company_users[1].hidden_modules).toEqual(['reports'])
    expect(db.companies[0].disabled_modules).toEqual(['warehouse', 'hr', 'legalization'])
    expect(actions).toEqual([{ type: 'modules-changed', companyId: 'A' }])
    await run(t, { akcja: 'pokaz', modul: 'insurance' })
    expect(db.company_users[0].hidden_modules).toEqual([])
  })

  it('w podglądzie „jako” nie ma ukrywania', () => {
    const schema = make(false, [], false).inputSchema as unknown as { safeParse: (v: unknown) => { success: boolean } }
    expect(schema.safeParse({ akcja: 'ukryj', modul: 'warehouse' }).success).toBe(false)
  })

  it('bez prawa zmiany zapis odmówiony także przy wykonaniu', async () => {
    const r = await run(make(false), { akcja: 'wlacz', modul: 'warehouse' })
    expect(r.ok).toBe(false)
    expect(db.companies[0].disabled_modules).toContain('warehouse')
  })

  it('każdy moduł z MODULES ma etykietę w narzędziu', () => {
    expect(MODULES.length).toBe(MODULE_KEYS.length)
  })
})

describe('blokada modułów w API (audyt Adaptive Business 360)', () => {
  const src = (p: string) => readFileSync(p, 'utf8')
  it.skipIf(IS_UA)('API Przetargów sprawdza moduł „Przetargi”, nie tylko „Oferty”', () => {
    for (const p of [
      'app/api/tenders/route.ts',
      'app/api/tenders/marks/route.ts',
      'app/api/tenders/refresh/route.ts',
      'app/api/tenders/[id]/attachments/route.ts',
      'app/api/tenders/[id]/files/route.ts',
      'app/api/tenders/[id]/notice/route.ts',
    ]) {
      expect(src(p), p).toContain("'tenders'")
      expect(src(p), p).not.toMatch(/guardCompany\([^)]*'offers'/)
    }
    // karta przetargu w edycji oferty znika, gdy Przetargi są wyłączone
    expect(src('app/api/tenders/by-offer/route.ts')).toContain("moduleDisabledMessage(companyId!, 'tenders')")
  })
  it('zmiany w Umowach firmy wymagają włączonego modułu „Umowy firmy”', () => {
    const list = src('app/api/contracts/route.ts')
    const one = src('app/api/contracts/[id]/route.ts')
    expect(list).toContain("{ permission: 'documents', module: 'contracts', write: true }")
    expect(one.match(/module: 'contracts'/g)?.length).toBe(2)
  })
})

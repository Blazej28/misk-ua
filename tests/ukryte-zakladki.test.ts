import { beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

type Row = Record<string, unknown>
const db: Record<string, Row[]> = { companies: [], company_users: [] }
let collide = 0
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const filters: [string, unknown][] = []
      let patch: Row | null = null
      const rows = () =>
        db[table].filter(r =>
          filters.every(([k, v]) =>
            Array.isArray(r[k]) ? `{${(r[k] as string[]).map(x => `"${x}"`).join(',')}}` === v : r[k] === v,
          ),
        )
      const q = {
        select: () => q,
        update: (p: Row) => ((patch = p), q),
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        maybeSingle: async () => ({ data: rows()[0] ? { ...rows()[0] } : null, error: null }),
        then: (res: (v: unknown) => void) => {
          if (patch && table === 'companies' && collide > 0) {
            collide--
            // ktoś inny w tej chwili ukrył Pocztę
            db.companies[0].hidden_tabs = ['/poczta']
          }
          const list = rows()
          if (patch) for (const r of list) Object.assign(r, patch)
          return res({ data: list, error: null })
        },
      }
      return q
    },
  }),
}))

import { MENU_TABS, applyTabChanges, findTabs, readTabChanges, resolveMenuTarget } from '@/lib/modules/tabs'
import { getHiddenTabs, setCompanyHiddenTabs } from '@/lib/modules/server'
import { describeWrite, needsConfirmation } from '@/lib/si-msk/pending-writes-core'
import { moduleManagerTool } from '@/lib/si-msk/module-manager'
import { groupsFor } from '@/lib/si-msk/tool-groups'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'

const A1 = '/hr/delegowanie'

beforeEach(() => {
  db.companies = [{ id: 'A', disabled_modules: [], hidden_tabs: [] }]
  db.company_users = [
    { company_id: 'A', user_id: 'u1', hidden_modules: [], hidden_tabs: [] },
    { company_id: 'A', user_id: 'u2', hidden_modules: [], hidden_tabs: ['/poczta'] },
  ]
  collide = 0
})

describe('lista zakładek zgodna z menu', () => {
  const nav = readFileSync('components/nav/use-nav-model.tsx', 'utf8')
  const office = nav.slice(nav.indexOf('const accountantTopItems'), nav.indexOf('const ownerToolsHidden'))
  const firm = nav.slice(nav.indexOf('const clientTopItems'), nav.indexOf('const allClientNavGroups'))
  const panel2 = readFileSync('components/nav/panel-v2.ts', 'utf8')

  it.each(MENU_TABS.map(t => [t.href, t] as const))('%s', (href, t) => {
    expect(existsSync(`app/(dashboard)${href}/page.tsx`), 'ekran istnieje').toBe(true)
    const has = (s: string) => s.includes(`href: '${href}'`)
    expect(has(firm), 'menu firmy').toBe(t.menu !== 'biuro')
    expect(has(office) || has(panel2), 'Panel księgowej').toBe(t.menu !== 'firma')
  })
  it('każda zakładka daje się znaleźć po swojej nazwie, bez powtórzeń', () => {
    expect(new Set(MENU_TABS.map(t => t.href)).size).toBe(MENU_TABS.length)
    for (const t of MENU_TABS) expect(findTabs(t.label)[0]?.href, t.label).toBe(t.href)
  })
})

describe('rozpoznanie prośby', () => {
  it('zakładka zamiast całego modułu, a nazwa modułu dalej oznacza moduł', () => {
    const tab = (a: Parameters<typeof resolveMenuTarget>[0]) => {
      const t = resolveMenuTarget(a)
      return t?.kind === 'tab' ? t.tab.href : (t?.key ?? null)
    }
    expect(tab({ zakladka: 'delegowanie za granicę' })).toBe(A1)
    expect(tab({ fraza: 'Nie potrzebuję zakładki delegowanie za granicę, możesz mi to wyłączyć.' })).toBe(A1)
    expect(tab({ zakladka: 'Delegowanie za granicę (A1)', modul: 'hr' })).toBe(A1)
    expect(tab({ zakladka: 'delegacje' })).toBe('/hr/delegacje')
    expect(tab({ fraza: 'ukryj kadry' })).toBe('hr')
    expect(tab({ fraza: 'ukryj magazyn' })).toBe('warehouse')
    // nieznana zakładka nigdy nie zamienia się w cały moduł
    expect(tab({ zakladka: 'Faktury', modul: 'hr' })).toBeNull()
  })
  it('czyszczenie danych z żądania', () => {
    expect(readTabChanges({ [A1]: true, '/invoices': true, '/poczta': 'x' })).toEqual({ [A1]: true })
    expect(readTabChanges(null)).toEqual({})
    expect(applyTabChanges([A1, '/obcy'], { [A1]: false, '/poczta': true })).toEqual(['/poczta'])
  })
  it('prośba o zakładkę włącza narzędzie „moduly”', () => {
    expect(groupsFor('przywróć zakładkę delegowanie')).toContain('firma')
    expect(groupsFor('nie potrzebuję zakładki delegowanie za granicę')).toContain('firma')
  })
})

describe('zapis dla całej firmy', () => {
  it('równoległa zmiana nie ginie', async () => {
    collide = 1
    expect(await setCompanyHiddenTabs('A', { [A1]: true })).toEqual({ ok: true, hidden: ['/poczta', A1] })
  })
})

describe('MiSKa', () => {
  const make = (over: Partial<Parameters<typeof moduleManagerTool>[0]> = {}) => {
    const actions: MiskaAssistantAction[] = []
    const t = moduleManagerTool({
      supabase: {} as never,
      companyId: 'A',
      userId: 'u1',
      canEdit: false,
      canHide: true,
      isSuperAdmin: false,
      actions,
      ...over,
    })
    const run = (args: Row) =>
      t.execute!(args as never, { toolCallId: 't', messages: [] }) as unknown as Promise<Record<string, unknown>>
    return { run, actions }
  }

  it('karta „Zapisz” mówi o zakładce, nie o module', () => {
    const mine = { akcja: 'ukryj', zakladka: 'Delegowanie za granicę (A1)' }
    expect(needsConfirmation('moduly', mine)).toBe(true)
    expect(describeWrite('moduly', mine)).toBe(
      'Приховати вкладку «Delegowanie za granicę (A1)» лише у вашому меню? Решта модуля і збережені дані залишаться.',
    )
    expect(describeWrite('moduly', { ...mine, akcja: 'wylacz' })).toContain('в меню всієї компанії')
    expect(needsConfirmation('moduly', { akcja: 'ukryj', zakladka: 'Faktury' })).toBe(false)
  })

  it('ukrywa i przywraca tylko w menu tej osoby', async () => {
    const { run, actions } = make()
    const r = await run({ akcja: 'ukryj', zakladka: 'delegowanie za granicę' })
    expect(r.ok).toBe(true)
    expect(await getHiddenTabs('A', 'u1')).toEqual({ mine: [A1], company: [] })
    expect(db.company_users[1].hidden_tabs).toEqual(['/poczta'])
    expect(db.companies[0].disabled_modules).toEqual([])
    expect(db.company_users[0].hidden_modules).toEqual([])
    expect(actions).toEqual([{ type: 'modules-changed', companyId: 'A' }])
    await run({ akcja: 'pokaz', zakladka: 'delegowanie za granicę' })
    expect((await getHiddenTabs('A', 'u1')).mine).toEqual([])
  })

  it('cała firma: tylko Właściciel; przywrócenie u siebie mówi, że firma dalej ją ukrywa', async () => {
    const no = await make().run({ akcja: 'wylacz', zakladka: 'delegowanie' })
    expect(no.ok).toBe(false)
    expect(db.companies[0].hidden_tabs).toEqual([])
    const { run } = make({ canEdit: true })
    expect((await run({ akcja: 'wylacz', zakladka: 'delegowanie' })).ok).toBe(true)
    expect(db.companies[0].hidden_tabs).toEqual([A1])
    expect(String((await make().run({ akcja: 'pokaz', zakladka: 'delegowanie' })).zapisano)).toContain('całej firmy')
    expect((await run({ akcja: 'wylacz', zakladka: 'Urlopy' })).ok).toBe(false)
    await run({ akcja: 'wlacz', zakladka: 'delegowanie' })
    expect(db.companies[0].hidden_tabs).toEqual([])
  })

  it('nieznana zakładka: błąd bez żadnej zmiany; szukaj podaje, że zakładkę da się ukryć osobno', async () => {
    const { run, actions } = make({ canEdit: true })
    expect((await run({ akcja: 'wylacz', zakladka: 'Faktury', modul: 'hr' })).ok).toBe(false)
    expect(db.companies[0].disabled_modules).toEqual([])
    expect(actions).toEqual([])
    const s = await run({ akcja: 'szukaj', fraza: 'delegowanie za granicę' })
    expect(String(s.zakladki)).toContain('można ukryć osobno')
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { describeRoute, routeManifest } from '../tools/guardian/trasy.mjs'

/**
 * Audyt 360° (A02): spis tras (kto, uprawnienie, zakres) powstaje z kodu – `node tools/guardian/trasy.mjs`.
 * Tu są zasady, których spis musi się trzymać. Samą obecność strażnika sprawdza route-guards.test.ts,
 * a zachowanie strażników macierz-dostepu.test.ts.
 */
const rows = routeManifest()
const id = (r: { method: string; route: string }) => `${r.method} ${r.route}`

/** Strażnicy bez rozróżnienia zapisu: zawieszone biuro i niepotwierdzony superadmin nadal tu zapisują. Lista tylko maleje. */
const WITHOUT_WRITE = new Set([
  'getTeamAccess', // Dostępy firmy: własne sprawdzenie roli (Właściciel/Administrator)
  'timesheetAccess', // Listy godzin: brygadzista może mieć dowolną rolę
  'stampAccess', // Pieczątki: dostęp z listy osób przy pieczątce
  'requireDemoOwner', // tylko firma demo
  'requireMiskInbox', // Maile z adresu MiSK: Właściciel nadaje dostęp osobom, także z rolą „Tylko podgląd”
])

describe('spis tras API', () => {
  it('obejmuje wszystkie trasy i opisuje strażnika z lib/ razem z jego uprawnieniem', () => {
    expect(rows.length).toBeGreaterThan(1100)
    const src = [
      "import { requireHrAccess } from '@/lib/hr/access'",
      'export async function POST() {',
      "  const g = await requireHrAccess('x', true)",
      '}',
      '',
    ].join('\n')
    expect(describeRoute('przyklad', src)[0]).toMatchObject({
      identity: 'członek firmy',
      permission: ['hr'],
      mutation: true,
    })
    expect(describeRoute('przyklad', 'export async function POST() {}\n')[0].identity).toBe('publiczna')
  })

  it('panel administracji tylko dla superadmina i obsługi MiSK, crony tylko dla zadań automatycznych', () => {
    // Zakończenie „Widoku jako” kasuje wyłącznie własne ciasteczko
    const open = new Set(['DELETE nimda/podglad'])
    const wrong = rows.filter(
      r =>
        (r.route.startsWith('nimda/') && !['superadmin', 'obsługa MiSK'].includes(r.identity) && !open.has(id(r))) ||
        (r.route.startsWith('cron/') && r.identity !== 'zadanie automatyczne'),
    )
    expect(wrong.map(id)).toEqual([])
  })

  it('strażnik z lib/ użyty przy zapisie przekazuje `write` dalej', () => {
    const wrappers = new Map<string, string>(
      rows
        .filter(r => r.mutation)
        .flatMap(r => r.wrapperFiles.map((w: { name: string; file: string }) => [w.name, w.file] as [string, string])),
    )
    const missing = [...wrappers].filter(([name, file]) => {
      const src = readFileSync(file, 'utf8')
      const start = src.search(new RegExp(`(function|const) ${name}\\b`))
      const next = src.slice(start + 1).search(/^(export |async |function )/m)
      const body = src.slice(start, next < 0 ? undefined : start + 1 + next)
      const direct = /\b(requireCompanyAccess|requireRowCompanyAccess|canAccessCompany)\(/.test(body)
      return (direct || name === 'getTeamAccess') && !/\bwrite\b/.test(body) && !WITHOUT_WRITE.has(name)
    })
    expect(missing).toEqual([])
  })

  it('zapisy bez wskazanego uprawnienia, obszaru i modułu nie przybywają', () => {
    // 22.12.2026: 115 metod, w których o prawie do zmiany decyduje sama rola; nowa trasa podaje permission, view albo module
    // 30.12.2026: +2 prośby o moduł do szefa – wysyła je każda osoba (żadnego uprawnienia), a rozpatruje tylko Właściciel
    //  oraz +1 ai-center/messages: ta sama trasa, od dziś ze sprawdzeniem zapisu, więc spis ją widzi
    const bare = rows.filter(
      r => r.mutation && r.identity === 'członek firmy' && !r.permission.length && !r.view.length && !r.module.length,
    )
    expect(bare.length, bare.map(id).join('\n')).toBeLessThanOrEqual(118)
  })
})

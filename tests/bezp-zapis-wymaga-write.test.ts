// Test kontraktowy: każda trasa API POST/PUT/PATCH/DELETE (także gdy zapis jest w funkcji z lib/)
// i sprawdza dostęp do firmy strażnikiem, mówi wprost, czy to zapis (`write: true`) czy nie (`write: false`).
// Bez tego rola „Tylko podgląd” (albo moduł „Tylko podgląd”) przechodzi przez strażnika i zapisuje dane
// (błąd znaleziony w module Kadry: osoba z podglądem i zaznaczonymi Kadrami dodawała pracowników).
import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const HANDLER =
  /^export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b|^export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\s*=/gm
const GUARD =
  /\b(requireCompanyAccess|requireRowCompanyAccess|requireHrAccess|requireHrAccessForPayroll|canAccessCompany|guardCompany|requireMiskInbox|timesheetAccess)\(/g
// Stałe opcji, które same zawierają `write: true`
const WRITE_CONSTS = ['WZ_WRITE']

function callArgs(src: string, open: number): string {
  let depth = 1
  let i = open
  while (depth && i < src.length) {
    if (src[i] === '(') depth++
    else if (src[i] === ')') depth--
    i++
  }
  return src.slice(open, i - 1)
}

/** Argumenty wywołania na najwyższym poziomie (przecinki w nawiasach i obiektach się nie liczą). */
function topLevelArgs(args: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of args) {
    if ('([{'.includes(ch)) depth++
    if (')]}'.includes(ch)) depth--
    if (ch === ',' && depth === 0) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur.trim()) out.push(cur)
  return out
}

/** guardCompany(companyId, permission, view, module, write) – zapis to 5. argument. */
function decided(name: string, args: string): boolean {
  if (name === 'guardCompany') return topLevelArgs(args).length >= 5
  return /\bwrite\s*:/.test(args) || WRITE_CONSTS.some(c => args.includes(c))
}

/** Lokalne funkcje trasy (`async function guardWrite(…) { … }`), także te wpisane między metodami. */
const LOCAL = /^(?:async\s+)?function\s+(\w+)[\s\S]*?^\}/gm

function missingWrite(): string[] {
  const out: string[] = []
  for (const file of globSync('app/api/**/route.ts')) {
    const src = readFileSync(file, 'utf8')
    const handlers = [...src.matchAll(HANDLER)]
    // Lokalny strażnik nad metodami (np. `guarded(id, write)`) też musi rozróżniać zapis – 21.12: bez tego usuwanie
    // wyciągu, dokumentów kadrowych i rozpisanie potrąceń przechodziło w zawieszonym biurze i module „Tylko podgląd”
    const helpers = [...src.slice(0, handlers[0]?.index ?? 0).matchAll(GUARD)].map(g =>
      callArgs(src, g.index! + g[0].length),
    )
    const decides = (a: string) => /\bwrite\b|WZ_WRITE/.test(a) || topLevelArgs(a).length >= 5
    const helperDecides = helpers.some(decides)
    // Strażnik wpisany między metodami (30.12: Badania sprzętu, `guardWrite` pod GET)
    const locals = [...src.matchAll(LOCAL)].map(f => ({
      name: f[1],
      calls: [...f[0].matchAll(GUARD)].map(g => callArgs(f[0], g.index! + g[0].length)),
    }))
    handlers.forEach((m, i) => {
      const name = m[1] ?? m[2]
      if (name === 'GET') return
      const body = src.slice(m.index, i + 1 < handlers.length ? handlers[i + 1].index : src.length).replace(LOCAL, '')
      // Zapis bywa w funkcji z lib/ (np. wystawienie faktury, import wyciągu) – wtedy w trasie nie widać .insert();
      // każda trasa POST/PUT/PATCH/DELETE ze strażnikiem decyduje więc wprost (audyt 20.12, S2-N02)
      const calls = [...body.matchAll(GUARD)].map(g => [g[1], callArgs(body, g.index! + g[0].length)] as const)
      if (!calls.length) {
        const used = locals
          .filter(f => f.calls.length && new RegExp(`\\b${f.name}\\(`).test(body))
          .flatMap(f => f.calls)
        if (used.length && !used.some(decides)) out.push(`${name} ${file} (lokalny strażnik)`)
        else if (helpers.length && !helperDecides) out.push(`${name} ${file} (lokalny strażnik)`)
        return
      }
      if (!calls.some(([guard, args]) => decided(guard, args))) out.push(`${name} ${file}`)
    })
  }
  return out.sort()
}

describe('Zapis w trasach API: strażnik dostępu z `write`', () => {
  it('każda trasa zmieniająca dane firmy ustawia write: true (albo świadomie write: false)', () => {
    expect(missingWrite()).toEqual([])
  })

  it('wszystkie trasy Kadr zmieniające dane wymagają zapisu (rola „Tylko podgląd” nie dodaje pracowników)', () => {
    const src = readFileSync('app/api/hr/employees/route.ts', 'utf8')
    const post = src.slice(src.indexOf('export async function POST'))
    expect(post).toMatch(/requireHrAccess\([^)]*\{\s*write:\s*true\s*\}\)/)
  })
})

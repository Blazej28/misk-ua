/**
 * Prosty fuzzing / testy właściwości bez zależności (fast-check nie jest zainstalowany).
 * Generator z seedem (mulberry32), zapis seeda i przypadku, minimalizacja: dla tekstów i tablic usuwanie kawałków
 * (delta debugging), dla liczb – przybliżanie do zera. Seed można nadpisać: FUZZ_SEED=123 pnpm vitest run tests/fuzz-…
 */

export type Rng = () => number

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const seedFromEnv = (fallback: number) => {
  const s = Number(process.env.FUZZ_SEED)
  return Number.isFinite(s) && s > 0 ? s : fallback
}

export const int = (r: Rng, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1))
export const pick = <T>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]
export const chance = (r: Rng, p: number) => r() < p

/** Kawałki tekstu, które psują parsery i formaty: Unicode RTL, emoji, znaki łączone, sterujące, XML, CSV, długie. */
export const NASTY_STRINGS = [
  '',
  ' ',
  '\u0000',
  '\u0001',
  '\u000B', // pionowy tabulator (miękki enter z Worda)
  '\u001F',
  '﻿',
  '￾',
  '‮', // RTL override
  'שלום',
  'مرحبا',
  '😀',
  '👨‍👩‍👧',
  'é', // e + akcent łączony
  'Zażółć gęślą jaźń',
  '<',
  '>',
  '&',
  '"',
  "'",
  ';',
  ',',
  '\t',
  '\n',
  '\r\n',
  ']]>',
  '<![CDATA[',
  '&lol;',
  '=1+1',
  '%s%n',
  '\\',
  '−', // minus U+2212
  '١٢٣', // cyfry arabskie
  '１２３', // cyfry pełnej szerokości
  'NaN',
  'Infinity',
  '-0',
  '1e400',
  '0x10',
] as const

export function nastyString(r: Rng, maxParts = 6): string {
  const n = int(r, 0, maxParts)
  let s = ''
  for (let i = 0; i < n; i++) s += chance(r, 0.7) ? pick(r, NASTY_STRINGS) : String.fromCharCode(int(r, 0, 0xffff))
  if (chance(r, 0.03)) s += 'x'.repeat(int(r, 300, 5000))
  return s
}

/** Kwoty skrajne: ujemne, zero, ułamki groszy, połówki, bardzo duże, NaN/Infinity, teksty z przecinkiem. */
export function nastyAmount(r: Rng): number | string {
  return pick(r, [
    () => 0,
    () => -0,
    () => 0.005,
    () => -0.005,
    () => 0.01,
    () => int(r, -100000, 100000) / 100,
    () => int(r, 0, 10_000_000_00) / 100,
    () => int(r, 0, 99999) + 0.005,
    () => 1e12,
    () => 9_999_999_999_999.99,
    () => 1e13,
    () => 1e15,
    () => Number.MAX_SAFE_INTEGER,
    () => 1e21,
    () => NaN,
    () => Infinity,
    () => -Infinity,
    () => '1 234,56',
    () => '1.234,56',
    () => '1,234.56',
    () => '12,5',
    () => '−12,50',
    () => 'abc',
    () => '',
    () => ' ',
  ])()
}

/** Przypadek z minimalizacją: zwraca pierwszy kontrprzykład po zmniejszeniu albo null. */
export function findCounterexample<T>(opts: {
  seed: number
  runs: number
  gen: (r: Rng) => T
  prop: (x: T) => boolean | string
  shrink?: (x: T) => T[]
}): { seed: number; run: number; original: T; minimal: T; message: string } | null {
  const r = mulberry32(opts.seed)
  const check = (x: T): string | null => {
    try {
      const v = opts.prop(x)
      return v === true ? null : typeof v === 'string' ? v : 'właściwość = false'
    } catch (e) {
      return `wyjątek: ${(e as Error)?.message ?? String(e)}`
    }
  }
  for (let run = 0; run < opts.runs; run++) {
    const x = opts.gen(r)
    const msg = check(x)
    if (msg === null) continue
    let minimal = x
    let message = msg
    if (opts.shrink) {
      let progress = true
      let guard = 0
      while (progress && guard++ < 500) {
        progress = false
        for (const c of opts.shrink(minimal)) {
          const m = check(c)
          if (m !== null) {
            minimal = c
            message = m
            progress = true
            break
          }
        }
      }
    }
    return { seed: opts.seed, run, original: x, minimal, message }
  }
  return null
}

/** Minimalizacja tekstu: usuwanie połówek, ćwiartek… i pojedynczych znaków. */
export function shrinkString(s: string): string[] {
  const out: string[] = []
  for (let size = Math.floor(s.length / 2); size >= 1; size = Math.floor(size / 2)) {
    for (let i = 0; i + size <= s.length; i += size) out.push(s.slice(0, i) + s.slice(i + size))
    if (out.length > 200) break
  }
  return out
}

/** Minimalizacja tablicy: usuwanie elementów. */
export function shrinkArray<T>(xs: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i++) out.push([...xs.slice(0, i), ...xs.slice(i + 1)])
  return out
}

/** XML 1.0 (§2.2 Char): dozwolone #x9 | #xA | #xD | [#x20-#xD7FF] | [#xE000-#xFFFD] | [#x10000-#x10FFFF]. */
export function invalidXmlChars(xml: string): string[] {
  const bad: string[] = []
  for (const ch of xml) {
    const c = ch.codePointAt(0)!
    const ok =
      c === 0x9 ||
      c === 0xa ||
      c === 0xd ||
      (c >= 0x20 && c <= 0xd7ff) ||
      (c >= 0xe000 && c <= 0xfffd) ||
      (c >= 0x10000 && c <= 0x10ffff)
    if (!ok) bad.push(`U+${c.toString(16).toUpperCase().padStart(4, '0')}`)
  }
  return bad
}

/** Poprawna data kalendarzowa RRRR-MM-DD (niezależnie od Date.parse, który przyjmuje np. 2026-02-31). */
export function isCalendarDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  if (mo < 1 || mo > 12 || d < 1) return false
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]
  return d <= dim
}

/** Grosze jako BigInt z zapisu dziesiętnego (niezależna arytmetyka do porównań). */
export function toCents(v: number): bigint {
  const s = v.toFixed(2)
  const neg = s.startsWith('-')
  const [w, f] = s.replace('-', '').split('.')
  const c = BigInt(w) * BigInt(100) + BigInt(f)
  return neg ? -c : c
}

/** Zaokrąglenie ułamka a/b (BigInt) połówką od zera. */
export function divRoundHalfAway(a: bigint, b: bigint): bigint {
  const neg = a < BigInt(0) !== b < BigInt(0)
  const A = a < BigInt(0) ? -a : a
  const B = b < BigInt(0) ? -b : b
  const q = (BigInt(2) * A + B) / (BigInt(2) * B)
  return neg ? -q : q
}

/**
 * Kontrast tekstu (WCAG 2.2 AA 1.4.3, audyt 18.12.2026 etap 2): jasne odcienie zieleni, żółci, pomarańczu,
 * turkusu i błękitu (500/600) mają na białym tle 2,5–4,1:1 (wymagane 4,5:1). W jasnym motywie tekst
 * w tych kolorach ma odcień 700 (w ciemnym dark:…-400). Ten sam powód: przyciemniony tekst pomocniczy
 * (text-muted-foreground/60–80) i bardzo przezroczysty biały tekst (text-white/30–45) na ciemnym tle.
 * Ikony mogą używać tych odcieni, ale reguła nie odróżnia ikon od tekstu, więc obejmuje całe app/ i components/.
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(__dirname, '..')
const RULES: { re: RegExp; fix: string }[] = [
  {
    re: /(?<![\w:/-])text-(emerald|green|amber|orange|yellow|lime|teal|sky)-(500|600)(?![\w/-])/,
    fix: 'text-…-700 (i dark:text-…-400)',
  },
  { re: /(?<![\w:/-])text-muted-foreground\/(60|70|80)(?![\w/-])/, fix: 'text-muted-foreground' },
  { re: /(?<![\w:/-])text-white\/(30|35|40|45)(?![\w/-])/, fix: 'text-white/55 lub jaśniej' },
]

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return files(p)
    return /\.tsx?$/.test(p) ? [p] : []
  })
}

describe('kontrast tekstu w klasach Tailwind', () => {
  it('reguły łapią słaby kontrast i przepuszczają poprawny', () => {
    expect(RULES[0].re.test('className="text-emerald-600"')).toBe(true)
    expect(RULES[0].re.test('className="text-emerald-700 dark:text-emerald-600"')).toBe(false)
    expect(RULES[0].re.test('className="hover:text-amber-600"')).toBe(false)
    expect(RULES[1].re.test('text-muted-foreground/70')).toBe(true)
    expect(RULES[2].re.test('text-white/40')).toBe(true)
    expect(RULES[2].re.test('text-white/60')).toBe(false)
  })

  it('app/ i components/ nie używają tekstu o słabym kontraście', () => {
    const bad: string[] = []
    for (const f of [...files(path.join(ROOT, 'app')), ...files(path.join(ROOT, 'components'))]) {
      fs.readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          for (const r of RULES) {
            const m = line.match(r.re)
            if (m) bad.push(`${path.relative(ROOT, f)}:${i + 1}: ${m[0].trim()} → ${r.fix}`)
          }
        })
    }
    expect(bad, `Tekst o kontraście poniżej 4,5:1:\n${bad.join('\n')}`).toEqual([])
  })
})

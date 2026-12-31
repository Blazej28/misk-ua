/**
 * Audyt architektury 20.12.2026 A-10: odczyt bez sprawdzenia `error` sprawia, że awaria bazy wygląda jak brak danych.
 * Zapadka: w miejscach liczących pieniądze i wysyłających do urzędów liczba odczytów `const { data } = await …`
 * bez `error` nie może rosnąć – nowy kod od razu sprawdza błąd. Zmniejszaj przy poprawkach, nigdy nie zwiększaj.
 */
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'fs'
import path from 'path'

const root = path.resolve(__dirname, '..')

/** Stan na 20.12.2026 (po poprawkach z audytu). */
const MAX_UNCHECKED: Record<string, number> = {
  'lib/bank': 26,
  'lib/ksef': 86,
  'app/api/cron': 2,
  'lib/invoicing/recurring.ts': 2,
  'lib/tax': 8,
}

function files(p: string, out: string[] = []): string[] {
  const abs = path.join(root, p)
  if (!statSync(abs).isDirectory()) return [abs]
  for (const name of readdirSync(abs)) {
    const rel = path.join(p, name)
    if (statSync(path.join(root, rel)).isDirectory()) files(rel, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(path.join(root, rel))
  }
  return out
}

const unchecked = (src: string) => [...src.matchAll(/\{ data(?:: [A-Za-z]+)? \} = await/g)].length

describe('odczyty bez sprawdzenia błędu – zapadka', () => {
  for (const [area, max] of Object.entries(MAX_UNCHECKED)) {
    it(`${area}: najwyżej ${max}`, () => {
      const n = files(area).reduce((sum, f) => sum + unchecked(readFileSync(f, 'utf8')), 0)
      expect(n).toBeLessThanOrEqual(max)
    })
  }
})

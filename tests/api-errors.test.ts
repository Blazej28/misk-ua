import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { API_ERRORS, apiError } from '@/lib/http/api-errors'

// Przegląd architektury J-04: częste komunikaty błędów API przez klucze (lib/http/api-errors.ts).

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return n === 'node_modules' ? [] : files(p)
    return /\.(ts|tsx)$/.test(n) ? [p] : []
  })
}

describe('apiError', () => {
  it('zwraca tekst, klucz i brak zapisu w pamięci podręcznej', async () => {
    const res = apiError(404, 'invoice_not_found')
    expect(res.status).toBe(404)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ success: false, error: 'Nie znaleziono faktury', code: 'invoice_not_found' })
  })

  it('teksty są unikalne i niepuste', () => {
    const texts = Object.values(API_ERRORS)
    expect(new Set(texts).size).toBe(texts.length)
    expect(texts.every(t => t.trim().length > 2)).toBe(true)
  })

  it('trasy nie wpisują tekstów z katalogu ani angielskich ogólników – używają apiError', () => {
    const known = new Set<string>([
      ...Object.values(API_ERRORS),
      'Unauthorized',
      'Internal server error',
      'Server error',
    ])
    const literal =
      /(?:NextResponse\.json\(\s*\{\s*(?:success:\s*false,\s*)?error:\s*'([^'\\]+)'\s*,?\s*\}\s*,\s*\{\s*status:|jsonError\(\s*\d{3}\s*,\s*'([^'\\]+)')/g
    const bad: string[] = []
    for (const f of ['app', 'lib'].flatMap(files)) {
      if (f.endsWith(join('lib', 'http', 'api-errors.ts'))) continue
      for (const m of readFileSync(f, 'utf8').matchAll(literal)) {
        const text = m[1] ?? m[2]
        if (known.has(text)) bad.push(`${f}: ${text}`)
      }
    }
    expect(bad).toEqual([])
  })
})

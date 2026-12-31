import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Biblioteka zod (ok. 60 KB po kompresji) sprawdza dane tylko na serwerze. Wystarczy jeden zwykły import modułu
 * ze schematem w komponencie klienckim, żeby trafiła do przeglądarki. Schemat trzymaj w osobnym pliku,
 * a w module wspólnym zostaw `import type`.
 */
const root = resolve(__dirname, '..')
const files = new Map<string, string[]>()
const IMPORT = /^(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm

function resolveLocal(from: string, spec: string): string | null {
  const base = spec.startsWith('@/')
    ? join(root, spec.slice(2))
    : spec.startsWith('.')
      ? resolve(dirname(from), spec)
      : null
  if (!base) return null
  return [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find(p => existsSync(p)) ?? null
}

function imports(file: string): string[] {
  let list = files.get(file)
  if (!list) {
    list = [...readFileSync(file, 'utf8').matchAll(IMPORT)].map(m => m[1])
    files.set(file, list)
  }
  return list
}

describe('zod nie trafia do przeglądarki', () => {
  it('żaden komponent kliencki nie dociąga zod przez zwykłe importy', () => {
    const start = ['app/**/*.tsx', 'components/**/*.{ts,tsx}']
      .flatMap(p => globSync(p, { cwd: root }))
      .map(p => join(root, p))
      .filter(p => /^\s*['"]use client/.test(readFileSync(p, 'utf8')))
    expect(start.length).toBeGreaterThan(100)
    const from = new Map<string, string | null>(start.map(p => [p, null]))
    const queue = [...start]
    const bad: string[] = []
    while (queue.length) {
      const file = queue.pop()!
      // „use server” w kliencie to tylko odwołanie do akcji, nie kod
      if (/^\s*['"]use server/.test(readFileSync(file, 'utf8'))) continue
      for (const spec of imports(file)) {
        if (spec === 'zod' || spec.startsWith('zod/')) {
          const path: string[] = []
          for (let f: string | null = file; f; f = from.get(f) ?? null) path.unshift(f.slice(root.length + 1))
          bad.push(path.join(' → '))
        }
        const next = resolveLocal(file, spec)
        if (next && !from.has(next)) {
          from.set(next, file)
          queue.push(next)
        }
      }
    }
    expect(bad).toEqual([])
  })
})

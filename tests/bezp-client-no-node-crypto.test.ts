import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import path from 'path'

// komponent kliencki importował lib/hr/contracts/statement-update.ts z `import crypto from 'crypto'`,
// przez co /hr/attendance ładowała polyfill crypto-browserify (~139 KiB gzip). Strażnik: żaden plik 'use client'
// nie ciągnie (statycznie, przez importy wartości) modułu Node 'crypto'.
const root = path.resolve(__dirname, '..')
const NODE_CRYPTO = new Set(['crypto', 'node:crypto'])

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

function resolveLocal(from: string, spec: string): string | null {
  const base = spec.startsWith('@/') ? path.join(root, spec.slice(2)) : path.resolve(path.dirname(from), spec)
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (existsSync(c) && statSync(c).isFile()) return c
  }
  return null
}

const cache = new Map<string, string[]>()
function valueImports(file: string): string[] {
  if (!cache.has(file)) {
    const src = readFileSync(file, 'utf8')
    const specs: string[] = []
    // `import type …` i `export type … from` nie trafiają do paczki – pomijamy.
    for (const m of src.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm))
      specs.push(m[1])
    cache.set(file, specs)
  }
  return cache.get(file)!
}

function pathToNodeCrypto(start: string): string[] | null {
  const seen = new Set<string>()
  const stack: { file: string; trail: string[] }[] = [{ file: start, trail: [start] }]
  while (stack.length) {
    const { file, trail } = stack.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    for (const spec of valueImports(file)) {
      if (NODE_CRYPTO.has(spec)) return trail
      if (!spec.startsWith('@/') && !spec.startsWith('.')) continue
      const next = resolveLocal(file, spec)
      if (next) stack.push({ file: next, trail: [...trail, next] })
    }
  }
  return null
}

describe('kod kliencki bez modułu Node crypto', () => {
  it('formularz oświadczenia ZUS (/hr/attendance) nie importuje crypto', () => {
    expect(pathToNodeCrypto(path.join(root, 'components/hr/zus-statement-update.tsx'))).toBeNull()
  })

  it("żaden plik 'use client' w app/ i components/ nie ciągnie crypto", () => {
    const clientFiles = [...walk(path.join(root, 'app')), ...walk(path.join(root, 'components'))].filter(f =>
      /^\s*['"]use client['"]/.test(readFileSync(f, 'utf8')),
    )
    expect(clientFiles.length).toBeGreaterThan(100)
    const bad = clientFiles
      .map(f => pathToNodeCrypto(f))
      .filter((t): t is string[] => !!t)
      .map(t => t.map(f => path.relative(root, f)).join(' → '))
    expect(bad).toEqual([])
  })
})

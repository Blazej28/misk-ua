// Vercel buduje tylko produkcję; podgląd gałęzi wyłącznie na żądanie ([podglad] w commicie) – koszty, 28.12.2026.
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

// Kod wyjścia: 1 = buduj, 0 = pomiń (Vercel „Ignored Build Step”)
const kod = (env: string, commit = 'Zmiana') =>
  spawnSync('bash', ['.github/scripts/vercel-pomin.sh'], {
    env: { ...process.env, VERCEL_ENV: env, VERCEL_GIT_COMMIT_MESSAGE: commit },
  }).status

describe('vercel-pomin.sh', () => {
  it('produkcja i przypadek niepewny zawsze się budują', () => {
    expect(kod('production')).toBe(1)
    expect(kod('')).toBe(1)
  })
  it('podgląd jest pomijany, chyba że commit o niego prosi', () => {
    expect(kod('preview')).toBe(0)
    expect(kod('preview', 'Nowy ekran [podglad]')).toBe(1)
  })
})

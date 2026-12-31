import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Optymalizacja CI: build e2e (MISK_E2E_BUILD=1) pomija powtórne sprawdzanie typów i używa cache Turbopacka.
// Na Vercelu build produkcyjny i podglądy muszą zawsze sprawdzać typy – niezależnie od zmiennych środowiska.
async function config(env: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v as string)
  vi.resetModules()
  return (await import('../next.config.mjs?ci=' + Math.random())).default as {
    typescript?: { ignoreBuildErrors?: boolean }
    experimental?: Record<string, unknown>
  }
}

describe('next.config.mjs: build e2e a build na Vercelu', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('zwykły build sprawdza typy i nie ma cache eksperymentalnego', async () => {
    const c = await config({ MISK_E2E_BUILD: '', VERCEL: '' })
    expect(c.typescript?.ignoreBuildErrors).toBe(false)
    expect(c.experimental?.turbopackFileSystemCacheForBuild).toBeUndefined()
  })

  it('„pnpm build” sprawdza typy osobno po next build, a błąd typów zatrzymuje wdrożenie', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
    expect(pkg.scripts.build).toContain('&& node .github/scripts/build.mjs &&')
    const src = readFileSync('.github/scripts/build.mjs', 'utf8')
    expect(src.indexOf("run('next'")).toBeGreaterThan(0)
    expect(src.indexOf("run('tsc'")).toBeGreaterThan(src.indexOf("run('next'"))
    expect(src).toContain('process.exit(')
  })

  it('na Vercelu MISK_E2E_BUILD nic nie zmienia', async () => {
    const c = await config({ MISK_E2E_BUILD: '1', VERCEL: '1' })
    expect(c.typescript?.ignoreBuildErrors).toBe(false)
    expect(c.experimental?.turbopackFileSystemCacheForBuild).toBeUndefined()
  })

  it('build e2e w CI: bez powtórnego tsc, z cache Turbopacka', async () => {
    const c = await config({ MISK_E2E_BUILD: '1', VERCEL: '' })
    expect(c.typescript?.ignoreBuildErrors).toBe(true)
    expect(c.experimental?.turbopackFileSystemCacheForBuild).toBe(true)
  })
})

describe('workflow „Sprawdzenie PR”: wymagany check obejmuje wszystkie zadania', () => {
  it('zadanie „sprawdzenie” czeka na typy, formatowanie i testy i pada, gdy któreś nie przeszło', async () => {
    const { readFileSync } = await import('node:fs')
    const yml = readFileSync('.github/workflows/sprawdzenie-pr.yml', 'utf8')
    const jobs = [...yml.slice(yml.indexOf('\njobs:')).matchAll(/^ {2}([a-z-]+):\s*$/gm)].map(m => m[1])
    expect(jobs).toContain('sprawdzenie')
    const others = jobs.filter(j => j !== 'sprawdzenie')
    expect(others.length).toBeGreaterThan(0)
    const needs =
      yml
        .match(/needs: \[([^\]]+)\]/)?.[1]
        .split(',')
        .map(s => s.trim()) ?? []
    expect(needs.sort()).toEqual(others.sort())
    expect(yml).toMatch(/sprawdzenie:\s*\n\s*if: always\(\)/)
    for (const step of ['pnpm typecheck', 'prettier --check', 'pnpm test']) expect(yml).toContain(step)
  })
})

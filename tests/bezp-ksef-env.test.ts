import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ksefApiBase, ksefEnvironment, ksefQrBase } from '@/lib/ksef/environment'

// środowisko KSeF z jednej konfiguracji (KSEF_ENV, domyślnie produkcja)

describe('środowisko KSeF (GLB-R02)', () => {
  it('domyślnie produkcja; KSEF_ENV=test/demo przełącza adresy', () => {
    expect(ksefEnvironment(undefined)).toBe('production')
    expect(ksefEnvironment('nieznane')).toBe('production')
    expect(ksefEnvironment(' TEST ')).toBe('test')
    expect(ksefApiBase('production')).toBe('https://api.ksef.mf.gov.pl/v2')
    expect(ksefApiBase('test')).toBe('https://api-test.ksef.mf.gov.pl/v2')
    expect(ksefApiBase('demo')).toBe('https://api-demo.ksef.mf.gov.pl/v2')
    expect(ksefQrBase('production')).toBe('https://qr.ksef.mf.gov.pl')
    expect(ksefQrBase('test')).toBe('https://qr-test.ksef.mf.gov.pl')
  })

  it('w kodzie nie ma już środowiska ani adresu API KSeF na sztywno', () => {
    const walk = (dir: string, out: string[] = []): string[] => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n)
        if (statSync(p).isDirectory()) walk(p, out)
        else if (/\.(ts|tsx)$/.test(n)) out.push(p)
      }
      return out
    }
    const bad = ['lib', 'app']
      .flatMap(d => walk(d))
      .filter(f => f !== join('lib', 'ksef', 'environment.ts'))
      .filter(f => {
        const code = readFileSync(f, 'utf8')
          .split('\n')
          .filter(l => !/^\s*(\*|\/\/)/.test(l))
          .join('\n')
        return (
          /['`]https:\/\/(api|qr)\.ksef\.mf\.gov\.pl/.test(code) ||
          (/ksef/i.test(f + code) && /environment: 'production'/.test(code) && !/courier|przesylk/i.test(f))
        )
      })
    expect(bad).toEqual([])
  })
})

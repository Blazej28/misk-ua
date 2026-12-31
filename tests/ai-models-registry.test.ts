import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AI_MODELS } from '@/lib/ai/models'

// Przegląd architektury F-08: nazwy modeli AI tylko w lib/ai/models.ts.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return n === 'node_modules' ? [] : files(p)
    return /\.(ts|tsx)$/.test(n) ? [p] : []
  })
}

describe('rejestr modeli AI', () => {
  it('ma domyślne modele', () => {
    expect(AI_MODELS.fast).toMatch(/\//)
    expect(AI_MODELS.smart).toMatch(/\//)
  })

  it('kod nie wpisuje nazw modeli poza rejestrem', () => {
    const bad: string[] = []
    for (const f of ['app', 'lib', 'components'].flatMap(files)) {
      if (f.endsWith(join('lib', 'ai', 'models.ts'))) continue
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
          if (/['"`](anthropic|openai|google)\/(claude|gpt|gemini)[^'"`]*['"`]/.test(line)) bad.push(`${f}:${i + 1}`)
        })
    }
    expect(bad).toEqual([])
  })
})

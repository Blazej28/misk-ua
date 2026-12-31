import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Znaczniki konfliktu gita w tekście (np. w opisie aplikacji dla MiSKi) nie psują kompilacji,
// więc łapiemy je tutaj.
const ROOTS = ['app', 'components', 'lib', 'scripts']
const EXT = /\.(ts|tsx|sql|md)$/

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? files(p) : EXT.test(name) ? [p] : []
  })
}

describe('znaczniki konfliktu', () => {
  it('nie ma ich w kodzie', () => {
    const bad = ROOTS.flatMap(files).filter(f => /^(<<<<<<<|>>>>>>>) /m.test(readFileSync(f, 'utf8')))
    expect(bad).toEqual([])
  })
})

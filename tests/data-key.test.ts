import { afterEach, describe, expect, it } from 'vitest'
import { makeSealer, secretChain } from '@/lib/security/data-key'

const ENV = [
  'MISK_DATA_KEY',
  'MISK_DATA_KEY_OLD',
  'TEST_MODULE_KEY',
  'SESSION_SECRET',
  'SUPABASE_SERVICE_ROLE_KEY',
] as const
const saved = Object.fromEntries(ENV.map(k => [k, process.env[k]]))
afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})
const set = (vals: Partial<Record<(typeof ENV)[number], string>>) => {
  for (const k of ENV) delete process.env[k]
  Object.assign(process.env, vals)
}
const sealer = () =>
  makeSealer({
    label: 'test',
    legacy: ['TEST_MODULE_KEY', 'SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'],
    prefix: 'v1.',
  })

describe('data-key', () => {
  it('bez MISK_DATA_KEY szyfruje jak dotąd pierwszym sekretem łańcucha', () => {
    set({ SESSION_SECRET: 'a'.repeat(40), SUPABASE_SERVICE_ROLE_KEY: 'b'.repeat(40) })
    expect(secretChain(['SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'])[0]).toBe('a'.repeat(40))
    const s = sealer().seal('tajne')
    expect(s.startsWith('v1.')).toBe(true)
    expect(sealer().open(s)).toBe('tajne')
    expect(sealer().isCurrent(s)).toBe(true)
  })

  it('po dodaniu MISK_DATA_KEY stare dane dalej się odczytują, nowe idą nowym kluczem', () => {
    set({ SESSION_SECRET: 'a'.repeat(40) })
    const old = sealer().seal('stare')
    set({ SESSION_SECRET: 'a'.repeat(40), MISK_DATA_KEY: 'n'.repeat(40) })
    expect(sealer().open(old)).toBe('stare')
    expect(sealer().isCurrent(old)).toBe(false)
    const fresh = sealer().seal('nowe')
    expect(sealer().isCurrent(fresh)).toBe(true)
    // nowy wpis nie da się odczytać samym starym sekretem
    set({ SESSION_SECRET: 'a'.repeat(40) })
    expect(() => sealer().open(fresh)).toThrow()
  })

  it('po przeszyfrowaniu można zmienić SESSION_SECRET', () => {
    set({ SESSION_SECRET: 'a'.repeat(40) })
    const old = sealer().seal('dane')
    set({ SESSION_SECRET: 'a'.repeat(40), MISK_DATA_KEY: 'n'.repeat(40) })
    const re = sealer().seal(sealer().open(old))
    set({ SESSION_SECRET: 'z'.repeat(40), MISK_DATA_KEY: 'n'.repeat(40) })
    expect(sealer().open(re)).toBe('dane')
    expect(() => sealer().open(old)).toThrow()
  })

  it('zmiana MISK_DATA_KEY z MISK_DATA_KEY_OLD nie gubi danych', () => {
    set({ MISK_DATA_KEY: 'n'.repeat(40) })
    const v = sealer().seal('x')
    set({ MISK_DATA_KEY: 'm'.repeat(40), MISK_DATA_KEY_OLD: 'n'.repeat(40) })
    expect(sealer().open(v)).toBe('x')
    expect(sealer().isCurrent(v)).toBe(false)
  })

  it('różne moduły mają różne klucze z tego samego sekretu', () => {
    set({ MISK_DATA_KEY: 'n'.repeat(40) })
    const a = makeSealer({ label: 'a', legacy: [], prefix: 'v1.' })
    const b = makeSealer({ label: 'b', legacy: [], prefix: 'v1.' })
    expect(() => b.open(a.seal('x'))).toThrow()
  })
})

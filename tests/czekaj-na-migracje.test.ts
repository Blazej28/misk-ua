import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { expectedMigrations, waitForMigrations } from '../.github/scripts/czekaj-na-migracje.mjs'

// Kod produkcyjny nie rusza na bazie bez swoich migracji (audyt 20.12.2026, AR5-02, AR5-N05)
describe('wdrożenie czeka na migracje', () => {
  const opt = { limitMs: 20, everyMs: 5 }

  it('lista: tylko nowe migracje, bez cofających i ręcznych', () => {
    const files = ['100-stara.sql', '471-a.sql', '471-a-ROLLBACK.sql', '472-reczna.sql', 'i18n.mjs']
    expect(expectedMigrations(files, (f: string) => (f.startsWith('472') ? '-- misk:recznie\n' : 'select 1'))).toEqual([
      '471-a.sql',
    ])
    expect(expectedMigrations(readdirSync('scripts'), (f: string) => readFileSync(`scripts/${f}`, 'utf8'))).toContain(
      '285-synchronizatsiia-pl-skhema.sql',
    )
  })
  it('czeka, aż migracja się pojawi', async () => {
    let n = 0
    const applied = async () => (++n < 3 ? ['a'] : ['a', 'b'])
    expect(await waitForMigrations(['a', 'b'], applied, { limitMs: 1000, everyMs: 1 })).toBe('ok')
  })
  it('migracja padła: zwraca brakujące (build zatrzymany)', async () => {
    expect(await waitForMigrations(['a', 'b'], async () => ['a'], opt)).toEqual(['b'])
  })
  it('baza niedostępna z builda nie zatrzymuje wdrożenia', async () => {
    const down = async () => {
      throw new Error('x')
    }
    expect(await waitForMigrations(['a'], down, opt)).toBe('brak-dostepu')
  })
})

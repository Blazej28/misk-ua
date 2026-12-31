import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/** Synchronizacja z PL potrafi przywrócić polskie adresy stron publicznych, których w UA nie ma (404). */
const OLD = /["'`]\/(funkcje|samouczki|dla-firm|dla-biur)(?=["'`/?#])/

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  )
}

describe('adresy stron publicznych w UA', () => {
  it('ekrany nie prowadzą do polskich adresów, których tu nie ma', () => {
    const bad = [...files('app'), ...files('components')].filter(f => OLD.test(readFileSync(f, 'utf8')))
    expect(bad).toEqual([])
  })
})

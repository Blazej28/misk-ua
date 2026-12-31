import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { normalizeDocumentRow } from '@/lib/documents/store'

/** Przegląd architektury C-06: wiersze `documents` wstawia tylko lib/documents/store.ts (insertDocuments). */
function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : files(p)
    return /\.(ts|tsx)$/.test(e.name) ? [p] : []
  })
}

describe('jedno wejście zapisu dokumentów', () => {
  it('nikt poza lib/documents/store.ts nie wstawia do documents', () => {
    const root = path.resolve(__dirname, '..')
    const bad = ['app', 'lib', 'components']
      .flatMap(d => files(path.join(root, d)))
      .map(f => path.relative(root, f).split(path.sep).join('/'))
      .filter(f => f !== 'lib/documents/store.ts')
      .filter(f =>
        /\.from\(\s*'documents'\s*\)\s*\.(insert|upsert)\(/.test(fs.readFileSync(path.join(root, f), 'utf8')),
      )
    expect(bad).toEqual([])
  })

  it('wiersz bez firmy jest odrzucany, nazwy plików przycięte', () => {
    expect(() => normalizeDocumentRow({ file_name: 'a.pdf' })).toThrow()
    const r = normalizeDocumentRow({ company_id: 'c', file_name: 'x'.repeat(400), file_sha256: 'ABC' })
    expect((r.file_name as string).length).toBe(250)
    expect(r.file_sha256).toBe('abc')
  })
})

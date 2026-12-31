import { describe, expect, test } from 'vitest'
import { ANALYSIS_KEEP_MS, isFresh, loadAnalysis, saveAnalysis, savedKey } from '@/lib/file-analysis/saved'

describe('Analiza plików: pamięć w przeglądarce', () => {
  test('zapis ważny dobę od ostatniej zmiany, osobno dla osoby i firmy', () => {
    const now = Date.UTC(2026, 11, 16, 12)
    expect(isFresh(now - ANALYSIS_KEEP_MS + 60_000, now)).toBe(true)
    expect(isFresh(now - ANALYSIS_KEEP_MS, now)).toBe(false)
    expect(savedKey('u1', 'company-1')).not.toBe(savedKey('u1', 'company-2'))
    expect(savedKey('u1', 'company-1')).not.toBe(savedKey('u2', 'company-1'))
  })

  test('bez IndexedDB (np. tryb prywatny) ekran działa dalej bez pamięci', async () => {
    const empty = { tables: [], instruction: 'x', refine: '', attempt: null, result: null, sheet: 0 }
    expect(await saveAnalysis('k', empty)).toBeNull()
    expect(await loadAnalysis('k')).toBeNull()
  })
})

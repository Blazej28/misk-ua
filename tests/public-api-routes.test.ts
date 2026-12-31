import { readdirSync, statSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { isPublicApi } from '@/lib/auth/api-access'

/** Przykładowe wartości segmentów dynamicznych tras publicznych (tokeny w formacie, jaki generuje kod). */
const SAMPLE: Record<string, string> = {
  token: '0123456789abcdef01234567',
}
const FORM_TOKEN = 'a'.repeat(40)

function routes(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...routes(p))
    else if (name === 'route.ts') out.push(dir)
  }
  return out
}

describe('trasy /api/public/narzedzia są publiczne w proxy', () => {
  it('zły token nie jest publiczny', () => {
    expect(isPublicApi('POST', '/api/public/narzedzia/xyz/photos')).toBe(false)
    expect(isPublicApi('POST', '/api/public/narzedzia/formularz/abc')).toBe(false)
    expect(isPublicApi('DELETE', '/api/public/narzedzia/0123456789abcdef01234567/photos')).toBe(false)
  })
})
